#!/usr/bin/env bash
# Bateria de testes da API standalone do FinFo (roda contra servidor local).
# Uso: ./test-api.sh [base_url] [db_path]  — padrões http://127.0.0.1:3123 e /tmp/finfo-test.db
# O db_path (2º argumento) é o MESMO arquivo que o servidor sob teste usa
# (DB_PATH): dois trechos do teste mexem direto no SQLite e precisam
# acertar o banco certo — com o padrão fixo, o teste da interação expirada
# atualizava um banco velho e falhava fora do caminho padrão.
set -u
BASE="${1:-http://127.0.0.1:3123}"
DB="${2:-/tmp/finfo-test.db}"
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

# 2b. 100 primeiros: preenche as 100 vagas do grant de powers (o usuário
# de teste principal vira a conta nº 101, SEM o grant — os testes de
# "sem power" (§7, §10, §26) dependem disso. O grant em si é testado
# no §33 com a conta nº 1 e a nº 100 daqui.
# LGPD (migração 0017): todo cadastro exige data de nascimento (18+) +
# os dois aceites — por isso CADA registerAccount desta bateria leva
# dateOfBirth 631152000000 (1990-01-01, 36 anos) + acceptedPrivacy e
# acceptedTerms true. Sem eles o cadastro é rejeitado (ver §35).
TOKEN_F1=""; TOKEN_F100=""
for i in $(seq 1 100); do
  act x registerAccount "{\"displayName\":\"Filler $i\",\"username\":\"filler$i\",\"email\":\"filler$i@teste.com\",\"password\":\"senha123\",\"dateOfBirth\":631152000000,\"acceptedPrivacy\":true,\"acceptedTerms\":true}"
  T=$(has "['data']['token']")
  [ "$i" = "1" ] && TOKEN_F1="$T"
  [ "$i" = "100" ] && TOKEN_F100="$T"
done
[ -n "$TOKEN_F1" ] && [ -n "$TOKEN_F100" ] && ok "100 fillers criados (vagas do grant)" || bad "fillers" "sem token"

# 3. registro
act x registerAccount '{"displayName":"Usuário Teste","username":"usuario_teste","email":"usuario@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN=$(has "['data']['token']")
[ -n "$TOKEN" ] && [ "$TOKEN" != "None" ] && ok "registro cria conta + token" || bad "registro" "$OUT"
expect_eq "registro: username" "['data']['account']['username']" "usuario_teste"

# 4. registro duplicado rejeitado
act x registerAccount '{"displayName":"Outro","username":"usuario_teste","email":"outro@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
expect_err "registro duplicado rejeitado" "já está em uso"

# 5. sessão válida / login errado / login certo
act x getSession "{\"token\":\"$TOKEN\"}"
expect_eq "getSession devolve a conta" "['data']['account']['username']" "usuario_teste"
act x loginAccount '{"identifier":"usuario_teste","password":"errada"}'
expect_err "login com senha errada rejeitado" "Senha incorreta"
act x loginAccount '{"identifier":"usuario@teste.com","password":"senha123"}'
TOKEN2=$(has "['data']['token']")
[ -n "$TOKEN2" ] && [ "$TOKEN2" != "None" ] && ok "login por e-mail funciona" || bad "login por e-mail" "$OUT"

# 6. criar grupo
act x createGroup '{"name":"Cidadela Teste","icon":"🛡️","tier":"standard","token":"'$TOKEN'"}'
GID=$(has "['data']['groupId']"); CODE=$(has "['data']['inviteCode']")
[ -n "$GID" ] && ok "createGroup: $GID / $CODE" || bad "createGroup" "$OUT"
case "$CODE" in FNF-*) ok "convite com prefixo FNF-";; *) bad "prefixo do convite" "$CODE";; esac
act x getState '{"token":"'$TOKEN'"}'
expect_eq "estado: 1 grupo" "['data']['groups'].__len__()" "1"
RID=$(has "['data']['groups'][0]['rooms'][0]['id']")
act x getState '{}'
expect_eq "estado sem sessão: 0 grupos" "['data']['groups'].__len__()" "0"

# 7. chat: enviar + listar (com power que NÃO possui -> fica texto puro)
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"Olá FinFo (six#hat)\",\"token\":\"$TOKEN\"}"
MID=$(has "['data']['message']['id']")
[ -n "$MID" ] && [ "$MID" != "None" ] && ok "sendMessage id=$MID" || bad "sendMessage" "$OUT"
expect_eq "six#hat sem o power: usedPowers vazio" "['data']['message']['usedPowers']" "[]"
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN\"}"
expect_eq "listMessages traz 2 msgs (sistema + minha)" "['data']['messages'].__len__()" "2"
expect_eq "listMessages: texto da minha msg" "['data']['messages'][1]['text']" "Olá FinFo (six#hat)"

# 8. catálogo: 171 powers
act x getPowersCatalog '{}'
expect_eq "catálogo: 171 powers" "['data']['powers'].__len__()" "171"

# 9. Coins pausados: comprar power rejeitado ("Coins em breve"); nem
# com saldo a compra destrava — o gasto com Coins está bloqueado no
# servidor até o lançamento das Coins.
act x buyMagic '{"magicId":"neon","token":"'$TOKEN'"}'
expect_err "buyMagic com Coins pausados rejeitado" "Coins em breve"
act x addCoins '{"amount":1000}'
expect_eq "addCoins: 1000" "['data']['coins']" "1000"
act x buyMagic '{"magicId":"neon","token":"'$TOKEN'"}'
expect_err "buyMagic com saldo mas Coins pausados rejeitado" "Coins em breve"
act x getState '{"token":"'$TOKEN'"}'
expect_eq "buyMagic rejeitado não gastou nada" "['data']['profile']['coins']" "1000"
expect_eq "buyMagic rejeitado não deu o power" "['data']['ownedMagics'].__contains__('neon')" "False"

# 10. agora (six#hat) sem o power Hat continua bloqueado; com six comprado, não.
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"(six#hat)\",\"token\":\"$TOKEN\"}"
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
act x loginAccount '{"identifier":"usuario_teste","password":"nova456"}'
TOKEN3=$(has "['data']['token']")
[ -n "$TOKEN3" ] && [ "$TOKEN3" != "None" ] && ok "login com a nova senha" || bad "login nova senha" "$OUT"

# 13. logout invalida a sessão
act x logout "{\"token\":\"$TOKEN3\"}"
expect_eq "logout ok" "['data']['ok']" "True"
act x getSession "{\"token\":\"$TOKEN3\"}"
expect_eq "getSession após logout = null" "['data']['account']" "None"

# 13b. sessão deslizante: 30 dias contados da ÚLTIMA ATIVIDADE, não do login.
# Quem usa o app não é deslogado por expiração; quem some 30 dias expira.
act x loginAccount '{"identifier":"usuario_teste","password":"nova456"}'
TOKEN_R=$(has "['data']['token']")
[ -n "$TOKEN_R" ] && [ "$TOKEN_R" != "None" ] && ok "login para teste de renovação" || bad "login renovação" "$OUT"
# Simula uma sessão quase vencendo (falta 1 dia): o próximo uso renova.
python3 - <<PYEOF
import sqlite3, time
c = sqlite3.connect("$DB")
c.execute("update sessions set expires_at=? where token=?", (int(time.time()*1000) + 24*3600*1000, "$TOKEN_R"))
c.commit()
print("expires_at antes:", c.execute("select expires_at from sessions where token=?", ("$TOKEN_R",)).fetchone()[0])
PYEOF
act x getSession "{\"token\":\"$TOKEN_R\"}"
expect_eq "getSession com 1 dia restante ainda devolve a conta" "['data']['account']['username']" "usuario_teste"
python3 - <<PYEOF
import sqlite3, time, sys
c = sqlite3.connect("$DB")
row = c.execute("select expires_at from sessions where token=?", ("$TOKEN_R",)).fetchone()
now = int(time.time()*1000)
if row and row[0] - now > 20*24*3600*1000:
    print("PASS: expires_at renovado para ~30 dias:", row[0] - now, "ms restantes")
    sys.exit(0)
print("FAIL: expires_at não renovou:", row)
sys.exit(1)
PYEOF
[ "$?" == "0" ] && ok "sessão renovada para ~30 dias ao usar com pouco tempo restante" || bad "renovação da sessão" ""
# Sessão já vencida: getSession devolve null e a linha é apagada.
python3 - <<PYEOF
import sqlite3
c = sqlite3.connect("$DB")
c.execute("update sessions set expires_at=1 where token=?", ("$TOKEN_R",))
c.commit()
PYEOF
act x getSession "{\"token\":\"$TOKEN_R\"}"
expect_eq "getSession com sessão vencida = null" "['data']['account']" "None"
python3 - <<PYEOF
import sqlite3, sys
c = sqlite3.connect("$DB")
n = c.execute("select count(*) from sessions where token=?", ("$TOKEN_R",)).fetchone()[0]
sys.exit(0 if n == 0 else 1)
PYEOF
[ "$?" == "0" ] && ok "sessão vencida é apagada do banco" || bad "sessão vencida apagada" ""

# 14. action desconhecida -> 404
OUT=$(curl -s -w "\n%{http_code}" -X POST "$BASE/actions" -H 'content-type: application/json' -d '{"action":"naoExiste","args":{}}')
echo "$OUT" | grep -q "404" && ok "action desconhecida = 404" || bad "action desconhecida" "$OUT"

# 15. Go Live via SFU (LiveKit): /health diz se está configurado; com config,
#    /livekit/token emite JWT para a sala de tela; sem config, 503.
LK_CFG=$(curl -s "$BASE/health" | python3 -c "import sys,json; print(json.load(sys.stdin).get('liveKitConfigured'))")
if [ "$LK_CFG" == "True" ]; then
  act x loginAccount '{"identifier":"usuario_teste","password":"nova456"}'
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

# 16. print no chat (imagem) + alterar nome de exibição
IMG1="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"Olha esse print\",\"image\":\"$IMG1\",\"token\":\"$TOKEN\"}"
expect_eq "sendMessage texto+print: image volta" "['data']['message']['image'][:22]" "data:image/png;base64,"
expect_eq "sendMessage texto+print: texto volta" "['data']['message']['text']" "Olha esse print"
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"\",\"image\":\"$IMG1\",\"token\":\"$TOKEN\"}"
expect_eq "sendMessage só print: image volta" "['data']['message']['image'][:22]" "data:image/png;base64,"
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"x\",\"image\":\"data:text/plain;base64,abcd\",\"token\":\"$TOKEN\"}"
expect_err "sendMessage imagem inválida rejeitada" "Imagem inválida"
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"\",\"image\":null,\"token\":\"$TOKEN\"}"
expect_err "sendMessage sem texto nem print rejeitada" "Escreva uma mensagem"
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN\"}"
expect_eq "listMessages traz o print" "['data']['messages'][-1]['image'][:22]" "data:image/png;base64,"
act x updateDisplayName "{\"token\":\"$TOKEN\",\"displayName\":\"Usuário Novo\"}"
expect_eq "updateDisplayName: nome novo" "['data']['account']['displayName']" "Usuário Novo"
act x getSession "{\"token\":\"$TOKEN\"}"
expect_eq "getSession reflete o nome novo" "['data']['account']['displayName']" "Usuário Novo"
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN\"}"
expect_eq "mensagem antiga passa a mostrar o nome novo" "['data']['messages'][1]['senderName']" "Usuário Novo"
act x updateDisplayName "{\"token\":\"$TOKEN\",\"displayName\":\"\"}"
expect_err "updateDisplayName vazio rejeitado" "Digite um nome"
act x updateDisplayName "{\"token\":\"$TOKEN\",\"displayName\":\"1234567890123456789012345678901\"}"
expect_err "updateDisplayName com 31 chars rejeitado" "30 caracteres"
act x updateDisplayName "{\"token\":\"sessao-invalida\",\"displayName\":\"X\"}"
expect_err "updateDisplayName sem sessão rejeitado" "Sessão expirada"

# 17. apagar/editar mensagem, só o autor (Task 5)
act x registerAccount '{"displayName":"Segundo Usuário","username":"usuario_b","email":"b@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_B=$(has "['data']['token']")
[ -n "$TOKEN_B" ] && [ "$TOKEN_B" != "None" ] && ok "segundo usuário registrado" || bad "segundo usuário" "$OUT"
UID_A=$(curl -s -X POST "$BASE/actions" -H 'content-type: application/json' -d "{\"action\":\"getSession\",\"args\":{\"token\":\"$TOKEN\"}}" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['account']['id'])")
UID_B=$(curl -s -X POST "$BASE/actions" -H 'content-type: application/json' -d "{\"action\":\"getSession\",\"args\":{\"token\":\"$TOKEN_B\"}}" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['account']['id'])")
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"Mensagem para editar\",\"token\":\"$TOKEN\"}"
MID2=$(has "['data']['message']['id']")
[ "$(has "['data']['message']['authorId']")" != "None" ] && ok "sendMessage com token registra authorId" || bad "authorId" "$OUT"
act x editMessage "{\"token\":\"$TOKEN_B\",\"messageId\":$MID2,\"text\":\"hack\"}"
expect_err "não-membro não edita" "não é membro"
act x deleteMessage "{\"token\":\"$TOKEN_B\",\"messageId\":$MID2}"
expect_err "não-membro não apaga" "não é membro"
act x editMessage "{\"token\":\"$TOKEN\",\"messageId\":$MID2,\"text\":\"Mensagem editada\"}"
expect_eq "autor edita: texto novo" "['data']['message']['text']" "Mensagem editada"
expect_eq "autor edita: edited" "['data']['message']['edited']" "True"
act x editMessage "{\"token\":\"$TOKEN\",\"messageId\":$MID2,\"text\":\"\"}"
expect_err "editar com texto vazio rejeitado" "Escreva o texto"
act x deleteMessage "{\"token\":\"$TOKEN\",\"messageId\":$MID2}"
expect_eq "autor apaga: ok" "['data']['ok']" "True"
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN\"}"
python3 -c "import sys,json; d=json.load(sys.stdin); ids=[m['id'] for m in d['data']['messages']]; sys.exit(0 if $MID2 not in ids else 1)" <<<"$OUT" && ok "mensagem apagada some da listagem" || bad "mensagem apagada ainda lista" "$OUT"
act x deleteMessage "{\"token\":\"$TOKEN\",\"messageId\":$MID2}"
expect_err "mensagem já apagada não apaga de novo" "Mensagem não encontrada"

# 18. reações, fixadas, digitando, busca e prévia de link (Task 7)
act x toggleReaction "{\"token\":\"$TOKEN\",\"kind\":\"room\",\"messageId\":$MID,\"emoji\":\"🔥\"}"
expect_eq "reagir: reacted" "['data']['reacted']" "True"
expect_eq "reagir: count 1" "['data']['reactions'][0]['count']" "1"
act x toggleReaction "{\"token\":\"$TOKEN\",\"kind\":\"room\",\"messageId\":$MID,\"emoji\":\"🔥\"}"
expect_eq "reagir de novo: remove" "['data']['reacted']" "False"
act x toggleReaction "{\"token\":\"$TOKEN\",\"kind\":\"room\",\"messageId\":$MID,\"emoji\":\"🤡\"}"
expect_err "emoji fora da lista rejeitado" "inválido"
act x toggleReaction "{\"token\":\"sessao-invalida\",\"kind\":\"room\",\"messageId\":$MID,\"emoji\":\"🔥\"}"
expect_err "reagir sem sessão rejeitado" "Sessão expirada"
act x togglePin "{\"token\":\"$TOKEN\",\"messageId\":$MID}"
expect_eq "fixar: pinned" "['data']['pinned']" "True"
act x listPinned "{\"roomId\":\"$RID\",\"token\":\"$TOKEN\"}"
expect_eq "listPinned traz 1" "['data']['messages'].__len__()" "1"
act x togglePin "{\"token\":\"$TOKEN\",\"messageId\":$MID}"
expect_eq "desafixar: pinned false" "['data']['pinned']" "False"
act x setTyping "{\"token\":\"$TOKEN\",\"roomId\":\"$RID\"}"
expect_eq "setTyping ok" "['data']['ok']" "True"
act x listTyping "{\"roomId\":\"$RID\",\"token\":\"$TOKEN_B\"}"
expect_err "listTyping para não-membro rejeitado" "não é membro"
act x listTyping "{\"roomId\":\"$RID\",\"token\":\"$TOKEN\"}"
expect_eq "listTyping não mostra a si mesmo" "['data']['typing'].__len__()" "0"
act x searchMessages "{\"roomId\":\"$RID\",\"query\":\"Olá FinFo\",\"token\":\"$TOKEN\"}"
expect_eq "searchMessages acha por palavra" "['data']['messages'].__len__()" "1"
act x searchMessages "{\"roomId\":\"$RID\",\"query\":\"zzznada\",\"token\":\"$TOKEN\"}"
expect_eq "searchMessages sem resultado" "['data']['messages'].__len__()" "0"
act x linkPreview '{"url":"https://example.invalid/pagina"}'
expect_eq "linkPreview sem leitura: domain" "['data']['domain']" "example.invalid"
expect_eq "linkPreview sem leitura: title null" "['data']['title']" "None"
act x linkPreview '{"url":"ftp://example.com/x"}'
expect_err "linkPreview só http(s)" "Só links http"

# 19. PV entre dois usuários + lista de conversas (Task 6)
PEER=$(curl -s -X POST "$BASE/actions" -H 'content-type: application/json' -d "{\"action\":\"getState\",\"args\":{\"token\":\"$TOKEN\"}}" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['groups'][0]['members'][0]['id'])")
[ -n "$PEER" ] && ok "peer do PV: $PEER" || bad "peer do PV" ""
act x sendPv "{\"peerId\":\"$PEER\",\"text\":\"Oi, tudo bem?\",\"token\":\"$TOKEN\"}"
expect_eq "sendPv ok" "['data']['ok']" "True"
act x listPv "{\"peerId\":\"$PEER\",\"token\":\"$TOKEN\"}"
expect_eq "listPv: fromSelf para o autor" "['data']['messages'][0]['fromSelf']" "True"
act x listPv "{\"peerId\":\"$PEER\",\"token\":\"$TOKEN_B\"}"
expect_eq "listPv: fromSelf false para o outro usuário" "['data']['messages'][0]['fromSelf']" "False"
act x sendPv "{\"peerId\":\"$PEER\",\"text\":\"Resposta do segundo\",\"token\":\"$TOKEN_B\"}"
expect_eq "sendPv do segundo ok" "['data']['ok']" "True"
act x listPv "{\"peerId\":\"$PEER\",\"token\":\"$TOKEN\"}"
expect_eq "PV tem 2 mensagens" "['data']['messages'].__len__()" "2"
PVMID=$(has "['data']['messages'][0]['id']")
act x sendPv "{\"peerId\":\"$PEER\",\"text\":\"Respondendo\",\"replyTo\":$PVMID,\"token\":\"$TOKEN\"}"
expect_eq "sendPv com resposta ok" "['data']['ok']" "True"
act x listPv "{\"peerId\":\"$PEER\",\"token\":\"$TOKEN\"}"
expect_eq "PV: resposta tem prévia" "['data']['messages'][2]['reply']['senderName']" "Você"
act x sendPv "{\"peerId\":\"$PEER\",\"text\":\"\",\"image\":\"$IMG1\",\"token\":\"$TOKEN\"}"
expect_eq "sendPv só print ok" "['data']['ok']" "True"
act x listPvThreads '{}'
expect_eq "listPvThreads: 1 conversa" "['data']['threads'].__len__()" "1"
expect_eq "listPvThreads: peer certo" "['data']['threads'][0]['peerId']" "$PEER"
PVMID2=$(curl -s -X POST "$BASE/actions" -H 'content-type: application/json' -d "{\"action\":\"listPv\",\"args\":{\"peerId\":\"$PEER\",\"token\":\"$TOKEN\"}}" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['messages'][1]['id'])")
act x editPvMessage "{\"token\":\"$TOKEN\",\"messageId\":$PVMID2,\"text\":\"editado por outro\"}"
expect_err "PV: outro usuário não edita" "Só quem escreveu"
act x deletePvMessage "{\"token\":\"$TOKEN\",\"messageId\":$PVMID2}"
expect_err "PV: outro usuário não apaga" "Só quem escreveu"
act x editPvMessage "{\"token\":\"$TOKEN_B\",\"messageId\":$PVMID2,\"text\":\"Resposta editada\"}"
expect_eq "PV: autor edita no PV" "['data']['message']['edited']" "True"
act x deletePvMessage "{\"token\":\"$TOKEN_B\",\"messageId\":$PVMID2}"
expect_eq "PV: autor apaga no PV" "['data']['ok']" "True"

# 20. amigos (Task 10)
act x sendFriendRequest "{\"token\":\"$TOKEN\",\"username\":\"usuario_b\"}"
expect_eq "pedido de amizade ok" "['data']['ok']" "True"
act x sendFriendRequest "{\"token\":\"$TOKEN\",\"username\":\"usuario_b\"}"
expect_err "pedido duplicado rejeitado" "Já existe um pedido"
act x sendFriendRequest "{\"token\":\"$TOKEN\",\"username\":\"usuario_teste\"}"
expect_err "adicionar a si mesmo rejeitado" "si mesmo"
act x sendFriendRequest "{\"token\":\"$TOKEN\",\"username\":\"ninguem_existe\"}"
expect_err "usuário inexistente rejeitado" "não encontrado"
act x listFriendRequests "{\"token\":\"$TOKEN_B\"}"
expect_eq "pedido aparece para o outro" "['data']['incoming'].__len__()" "1"
act x respondFriendRequest "{\"token\":\"$TOKEN_B\",\"fromUserId\":\"$UID_A\",\"accept\":true}"
expect_eq "aceitar pedido ok" "['data']['ok']" "True"
act x listFriends "{\"token\":\"$TOKEN\"}"
expect_eq "amigos: 1 amigo" "['data']['friends'].__len__()" "1"
expect_eq "amigos: outro online" "['data']['friends'][0]['online']" "True"
act x removeFriend "{\"token\":\"$TOKEN\",\"friendUserId\":\"$UID_B\"}"
expect_eq "remover amigo ok" "['data']['ok']" "True"
act x listFriends "{\"token\":\"$TOKEN\"}"
expect_eq "amigos: lista vazia após remover" "['data']['friends'].__len__()" "0"

# 21. identidade por usuário: dois usuários, dois nomes (fix "nomes iguais")
# A reloga: o login reivindica a linha legada "me" do grupo para A.
act x loginAccount '{"identifier":"usuario_teste","password":"nova456"}'
TOKEN_A=$(has "['data']['token']")
[ -n "$TOKEN_A" ] && [ "$TOKEN_A" != "None" ] && ok "A reloga (login reivindica linha legada)" || bad "A reloga" "$OUT"
# B entra no grupo pelo convite
act x joinByInvite "{\"code\":\"$CODE\",\"token\":\"$TOKEN_B\"}"
expect_eq "B entra no grupo pelo convite" "['data']['groupId']" "$GID"
# getState como A: 2 membros, nomes distintos, isSelf só na linha de A
act x getState "{\"token\":\"$TOKEN_A\"}"
expect_eq "getState (A): 2 membros" "['data']['groups'][0]['members'].__len__()" "2"
python3 -c "
import sys,json
ms=json.load(sys.stdin)['data']['groups'][0]['members']
names=sorted(m['name'] for m in ms)
assert names==['Segundo Usuário','Usuário Novo'], names
selves=[m['name'] for m in ms if m['isSelf']]
assert selves==['Usuário Novo'], selves
" <<<"$OUT" && ok "getState (A): nomes distintos, isSelf só em A" || bad "getState (A) membros" "$OUT"
# getState como B: isSelf invertido (só a linha de B)
act x getState "{\"token\":\"$TOKEN_B\"}"
python3 -c "
import sys,json
ms=json.load(sys.stdin)['data']['groups'][0]['members']
selves=[m['name'] for m in ms if m['isSelf']]
assert selves==['Segundo Usuário'], selves
" <<<"$OUT" && ok "getState (B): isSelf só em B" || bad "getState (B) isSelf" "$OUT"
# A e B enviam mensagens: cada uma mostra o próprio remetente
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"Mensagem da A\",\"token\":\"$TOKEN_A\"}"
MIDA=$(has "['data']['message']['id']")
expect_eq "msg A: remetente A" "['data']['message']['senderName']" "Usuário Novo"
SID_A=$(has "['data']['message']['senderId']")
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"Mensagem da B\",\"token\":\"$TOKEN_B\"}"
MIDB=$(has "['data']['message']['id']")
expect_eq "msg B: remetente B" "['data']['message']['senderName']" "Segundo Usuário"
SID_B=$(has "['data']['message']['senderId']")
[ "$SID_A" != "$SID_B" ] && ok "msg A e B: senderId distintos ($SID_A / $SID_B)" || bad "senderId iguais" "$SID_A $SID_B"
# A renomeia: B não muda (nem a linha de membro, nem a mensagem)
act x updateDisplayName "{\"token\":\"$TOKEN_A\",\"displayName\":\"Usuário Renomeado\"}"
expect_eq "A renomeia" "['data']['account']['displayName']" "Usuário Renomeado"
act x getState "{\"token\":\"$TOKEN_B\"}"
python3 -c "
import sys,json
ms=json.load(sys.stdin)['data']['groups'][0]['members']
names=sorted(m['name'] for m in ms)
assert names==['Segundo Usuário','Usuário Renomeado'], names
" <<<"$OUT" && ok "renomear A não renomeia B (membros)" || bad "renomear A afetou B" "$OUT"
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN\"}"
python3 -c "
import sys,json
ms={m['id']: m['senderName'] for m in json.load(sys.stdin)['data']['messages']}
assert ms[$MIDA]=='Usuário Renomeado', ms
assert ms[$MIDB]=='Segundo Usuário', ms
" <<<"$OUT" && ok "renomear A: msg A muda, msg B fica" || bad "renomear A nas mensagens" "$OUT"
# getState sem token não vê nenhum grupo (privacidade: sem sessão, nada)
act x getState '{}'
expect_eq "getState sem token: 0 grupos" "['data']['groups'].__len__()" "0"

# 22. privacidade (modelo Discord): só membros veem o grupo
# C é uma terceira conta, nunca convidada: vê zero grupos e não consegue
# nem ler nem escrever na sala de A/B.
act x registerAccount '{"displayName":"Terceiro Usuário","username":"usuario_c","email":"c@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_C=$(has "['data']['token']")
[ -n "$TOKEN_C" ] && [ "$TOKEN_C" != "None" ] && ok "terceiro usuário registrado" || bad "terceiro usuário" "$OUT"
act x getState "{\"token\":\"$TOKEN_C\"}"
expect_eq "C vê 0 grupos" "['data']['groups'].__len__()" "0"
BEFORE=$(curl -s -X POST "$BASE/actions" -H 'content-type: application/json' -d "{\"action\":\"listMessages\",\"args\":{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN_A\"}}" | python3 -c "import sys,json; print(len(json.load(sys.stdin)['data']['messages']))")
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"Mensagem de intruso\",\"token\":\"$TOKEN_C\"}"
expect_err "C não envia mensagem no grupo alheio" "não é membro"
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN_C\"}"
expect_err "C não lê as mensagens do grupo alheio" "não é membro"
act x searchMessages "{\"roomId\":\"$RID\",\"query\":\"Olá\",\"token\":\"$TOKEN_C\"}"
expect_err "C não busca no grupo alheio" "não é membro"
act x listPinned "{\"roomId\":\"$RID\",\"token\":\"$TOKEN_C\"}"
expect_err "C não lê as fixadas do grupo alheio" "não é membro"
act x setTyping "{\"token\":\"$TOKEN_C\",\"roomId\":\"$RID\"}"
expect_err "C não marca digitando no grupo alheio" "não é membro"
act x voiceJoin "{\"roomId\":\"$RID\",\"peerId\":\"peer-c\",\"displayName\":\"Terceiro Usuário\",\"pawn\":\"👤\",\"token\":\"$TOKEN_C\"}"
expect_err "C não entra na voz do grupo alheio" "não é membro"
act x createGroup '{"name":"Grupo sem sessão","icon":"🚫","tier":"standard"}'
expect_err "createGroup sem sessão rejeitado" "token: Invalid input"
act x createGroup '{"name":"Grupo sem sessão","icon":"🚫","tier":"standard","token":"sessao-invalida"}'
expect_err "createGroup com sessão inválida rejeitado" "Sessão expirada"
AFTER=$(curl -s -X POST "$BASE/actions" -H 'content-type: application/json' -d "{\"action\":\"listMessages\",\"args\":{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN_A\"}}" | python3 -c "import sys,json; print(len(json.load(sys.stdin)['data']['messages']))")
[ "$BEFORE" == "$AFTER" ] && ok "mensagem de intruso não foi guardada ($BEFORE msgs)" || bad "mensagem de intruso guardada" "$BEFORE -> $AFTER"
# C entra pelo convite: passa a ver o grupo e a escrever nele
act x joinByInvite "{\"code\":\"$CODE\",\"token\":\"$TOKEN_C\"}"
expect_eq "C entra pelo convite" "['data']['groupId']" "$GID"
act x getState "{\"token\":\"$TOKEN_C\"}"
expect_eq "C vê 1 grupo após o convite" "['data']['groups'].__len__()" "1"
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"Oi, entrei pelo convite\",\"token\":\"$TOKEN_C\"}"
expect_eq "C envia após entrar" "['data']['message']['senderName']" "Terceiro Usuário"
act x editMessage "{\"token\":\"$TOKEN_C\",\"messageId\":$MIDA,\"text\":\"hack de membro\"}"
expect_err "membro não-autor não edita" "Só quem escreveu"
act x deleteMessage "{\"token\":\"$TOKEN_C\",\"messageId\":$MIDA}"
expect_err "membro não-autor não apaga" "Só quem escreveu"
act x toggleReaction "{\"token\":\"$TOKEN_C\",\"kind\":\"room\",\"messageId\":$MIDA,\"emoji\":\"🔥\"}"
expect_eq "membro pode reagir" "['data']['reacted']" "True"
act x toggleReaction "{\"token\":\"$TOKEN_C\",\"kind\":\"room\",\"messageId\":$MIDA,\"emoji\":\"🔥\"}"
expect_eq "membro remove a reação" "['data']['reacted']" "False"
act x setTyping "{\"token\":\"$TOKEN_A\",\"roomId\":\"$RID\"}"
act x listTyping "{\"roomId\":\"$RID\",\"token\":\"$TOKEN_C\"}"
expect_eq "C vê quem digita (outro membro)" "['data']['typing'][0]['displayName']" "Usuário Renomeado"
act x searchMessages "{\"roomId\":\"$RID\",\"query\":\"Olá FinFo\",\"token\":\"$TOKEN_C\"}"
expect_eq "C busca após entrar e acha" "['data']['messages'].__len__()" "1"
# D é um usuário novinho: começa vazio
act x registerAccount '{"displayName":"Quarto Usuário","username":"usuario_d","email":"d@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_D=$(has "['data']['token']")
act x getState "{\"token\":\"$TOKEN_D\"}"
expect_eq "D (novo) vê 0 grupos" "['data']['groups'].__len__()" "0"
# sem sessão, nada: nem grupos, nem perfil
act x getState '{}'
expect_eq "sem sessão: 0 grupos" "['data']['groups'].__len__()" "0"
expect_eq "sem sessão: perfil vazio (0 coins)" "['data']['profile']['coins']" "0"

# 23. convite por LINK (task 2): resolveInvite público + entrar pelo link
# A prévia revela só nome/ícone/nº de membros; o link sozinho não dá acesso.
act x resolveInvite "{\"code\":\"$CODE\"}"
expect_eq "resolveInvite válido: nome" "['data']['group']['name']" "Cidadela Teste"
expect_eq "resolveInvite válido: ícone" "['data']['group']['icon']" "🛡️"
expect_eq "resolveInvite válido: membros" "['data']['group']['memberCount']" "3"
act x resolveInvite '{"code":"FNF-XXXX-XX"}'
expect_err "resolveInvite inválido" "Convite inválido"
# D resolve o convite mas ainda não é membro: não vê o grupo
act x resolveInvite "{\"code\":\"$CODE\"}"
expect_eq "D resolve o convite (sem acesso)" "['data']['group']['name']" "Cidadela Teste"
act x getState "{\"token\":\"$TOKEN_D\"}"
expect_eq "D continua com 0 grupos antes de aceitar" "['data']['groups'].__len__()" "0"
# D aceita pelo código do link: entra e vê o grupo
act x joinByInvite "{\"code\":\"$CODE\",\"token\":\"$TOKEN_D\"}"
expect_eq "D entra pelo código do link" "['data']['groupId']" "$GID"
act x getState "{\"token\":\"$TOKEN_D\"}"
expect_eq "D vê 1 grupo após aceitar" "['data']['groups'].__len__()" "1"
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"Entrei pelo link\",\"token\":\"$TOKEN_D\"}"
expect_eq "D envia após aceitar o link" "['data']['message']['senderName']" "Quarto Usuário"
# Entrar de novo no mesmo grupo: idempotente (sem linha duplicada nem erro)
act x joinByInvite "{\"code\":\"$CODE\",\"token\":\"$TOKEN_D\"}"
expect_eq "re-entrar no mesmo grupo não dá erro" "['data']['groupId']" "$GID"
act x getState "{\"token\":\"$TOKEN_D\"}"
expect_eq "re-entrar não duplica o grupo" "['data']['groups'].__len__()" "1"
# Caminho do link no servidor: /invite/<código> serve o app, outras rotas 404
CODE_HTTP=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/invite/$CODE")
[ "$CODE_HTTP" == "200" ] && ok "GET /invite/<código> = 200 (app)" || bad "GET /invite/<código>" "$CODE_HTTP"
curl -s "$BASE/invite/$CODE" | grep -q "FinFo" && ok "GET /invite/<código> serve o HTML do app" || bad "GET /invite/<código> HTML" ""
CODE_HTTP2=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/invite/FNF-XXXX-XX")
[ "$CODE_HTTP2" == "200" ] && ok "GET /invite/<código inválido> = 200 (a tela mostra o erro)" || bad "GET /invite/<código inválido>" "$CODE_HTTP2"
CODE_HTTP3=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/rota-que-nao-existe")
[ "$CODE_HTTP3" == "404" ] && ok "rota desconhecida continua 404" || bad "rota desconhecida" "$CODE_HTTP3"

# 24. trade seguro REMOVIDO na 1.0.13 (pedido do Allef): as actions
# createTrade/listTrades não existem mais — chamar qualquer uma delas
# devolve 404 "Action desconhecida". A tabela `trades` fica dormente no
# banco (sem migração de DROP: apagar tabela de produção é irreversível).
# O top-up de teste continua aqui porque a §32 espera saldo 2000.
act x addCoins '{"amount":1000}'
expect_eq "saldo para os testes seguintes" "['data']['coins']" "2000"
act x createTrade "{\"partnerId\":\"$MIDB\",\"partnerName\":\"Segundo Usuário\",\"coinsOffered\":0,\"itemLabel\":\"Power Rubi\"}"
expect_err "createTrade removida (404 Action desconhecida)" "Action desconhecida"
act x listTrades '{"limit":10}'
expect_err "listTrades removida (404 Action desconhecida)" "Action desconhecida"

# 25. Plataforma de Desenvolvedores (Fase 1): portal + OAuth2 + bots
# O segredo e os tokens vivem só em variáveis do shell — nunca vão para
# arquivo nem para o log (nunca use `echo $SECRET` etc.).
REDIR="http://localhost:9999/callback"
act x createDevApp "{\"name\":\"App Teste Dev\",\"description\":\"App de teste da Fase 1\",\"token\":\"$TOKEN\"}"
DEVAPPID=$(has "['data']['app']['id']")
DEVCID=$(has "['data']['app']['clientId']")
DEVSECRET=$(has "['data']['clientSecret']")
[ -n "$DEVAPPID" ] && ok "createDevApp: $DEVAPPID" || bad "createDevApp" "$OUT"
case "$DEVCID" in finfo_*) ok "createDevApp: clientId com prefixo finfo_";; *) bad "prefixo do clientId" "$DEVCID";; esac
[ "${#DEVSECRET}" == "64" ] && ok "createDevApp: segredo em claro com 64 chars (só aqui)" || bad "segredo da app" "len=${#DEVSECRET}"
act x listDevApps "{\"token\":\"$TOKEN\"}"
case "$OUT" in
  *client_secret_hash*|*clientSecretHash*|*clientSecret*) bad "listDevApps vaza segredo/hash" "$OUT" ;;
  *) ok "listDevApps: sem segredo nem hash na resposta" ;;
esac
expect_eq "listDevApps: 1 app" "['data']['apps'].__len__()" "1"
expect_eq "listDevApps: nome" "['data']['apps'][0]['name']" "App Teste Dev"
act x getDevApp "{\"appId\":\"$DEVAPPID\",\"token\":\"$TOKEN_B\"}"
expect_err "getDevApp de outro dono rejeitado" "Só o dono"
act x updateDevApp "{\"appId\":\"$DEVAPPID\",\"redirectUris\":[\"http://evil.com/cb\"],\"token\":\"$TOKEN\"}"
expect_err "redirect URI http público rejeitado" "Redirect URI inválido"
act x updateDevApp "{\"appId\":\"$DEVAPPID\",\"redirectUris\":[\"$REDIR\"],\"token\":\"$TOKEN\"}"
expect_eq "redirect URI localhost salvo" "['data']['app']['redirectUris'][0]" "$REDIR"
# authorize: cliente ruim / redirect ruim / não-admin instalando bot
CODE_HTTP=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/oauth2/authorize?client_id=finfo_nope&redirect_uri=$REDIR&response_type=code&scope=identify&state=s1&session=$TOKEN")
[ "$CODE_HTTP" == "400" ] && ok "authorize com client_id ruim = 400" || bad "authorize client ruim" "$CODE_HTTP"
CODE_HTTP=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/oauth2/authorize?client_id=$DEVCID&redirect_uri=http://evil.com/cb&response_type=code&scope=identify&state=s1&session=$TOKEN")
[ "$CODE_HTTP" == "400" ] && ok "authorize com redirect_uri não registrado = 400" || bad "authorize redirect ruim" "$CODE_HTTP"
OUT=$(curl -s "$BASE/oauth2/authorize?client_id=$DEVCID&redirect_uri=$REDIR&response_type=code&scope=identify%20bot&state=s1&group_id=$GID&session=$TOKEN_B")
echo "$OUT" | grep -q "Só um admin pode instalar bots" && ok "authorize bot por não-admin = erro de admin" || bad "authorize bot não-admin" "$(echo "$OUT" | head -c 200)"
# consentimento (round 1: scope identify) + negar
rm -f /tmp/finfo-oauth-cookies.txt
curl -s -c /tmp/finfo-oauth-cookies.txt "$BASE/oauth2/authorize?client_id=$DEVCID&redirect_uri=$REDIR&response_type=code&scope=identify&state=teste-estado&session=$TOKEN" -o /tmp/finfo-consent.html -w "%{http_code}" > /tmp/finfo-consent-code.txt
[ "$(cat /tmp/finfo-consent-code.txt)" == "200" ] && ok "consentimento: 200" || bad "consentimento HTTP" "$(cat /tmp/finfo-consent-code.txt)"
grep -q "App Teste Dev" /tmp/finfo-consent.html && ok "consentimento mostra o nome da app" || bad "consentimento sem nome" ""
grep -q "identify" /tmp/finfo-consent.html && ok "consentimento mostra o scope pedido" || bad "consentimento sem scope" ""
NONCE=$(grep -o 'name="nonce" value="[^"]*"' /tmp/finfo-consent.html | sed 's/.*value="//; s/"//')
[ -n "$NONCE" ] && ok "consentimento traz nonce anti-CSRF" || bad "nonce do consentimento" ""
LOC=$(curl -s -b /tmp/finfo-oauth-cookies.txt -o /dev/null -w "%{redirect_url}" -X POST "$BASE/oauth2/authorize" \
  --data-urlencode "client_id=$DEVCID" --data-urlencode "redirect_uri=$REDIR" --data-urlencode "response_type=code" \
  --data-urlencode "scope=identify" --data-urlencode "state=teste-estado" --data-urlencode "session=$TOKEN" \
  --data-urlencode "nonce=$NONCE" --data-urlencode "decision=deny")
case "$LOC" in
  *"$REDIR?error=access_denied&state=teste-estado"*) ok "negar redireciona com error=access_denied + state" ;;
  *) bad "negar" "$LOC" ;;
esac
# consentimento (round 1 de novo) + aprovar -> código
curl -s -c /tmp/finfo-oauth-cookies.txt "$BASE/oauth2/authorize?client_id=$DEVCID&redirect_uri=$REDIR&response_type=code&scope=identify&state=teste-estado&session=$TOKEN" -o /tmp/finfo-consent.html
NONCE=$(grep -o 'name="nonce" value="[^"]*"' /tmp/finfo-consent.html | sed 's/.*value="//; s/"//')
LOC=$(curl -s -b /tmp/finfo-oauth-cookies.txt -o /dev/null -w "%{redirect_url}" -X POST "$BASE/oauth2/authorize" \
  --data-urlencode "client_id=$DEVCID" --data-urlencode "redirect_uri=$REDIR" --data-urlencode "response_type=code" \
  --data-urlencode "scope=identify" --data-urlencode "state=teste-estado" --data-urlencode "session=$TOKEN" \
  --data-urlencode "nonce=$NONCE" --data-urlencode "decision=approve")
case "$LOC" in
  *"$REDIR?code="*"&state=teste-estado"*) ok "aprovar redireciona com code + state" ;;
  *) bad "aprovar" "$LOC" ;;
esac
DEVCODE=$(echo "$LOC" | sed -n 's/.*[?&]code=\([^&]*\).*/\1/p')
[ "${#DEVCODE}" == "64" ] && ok "código de autorização com 64 chars" || bad "código" "len=${#DEVCODE}"
# trocar o código por tokens + /oauth2/@me
OUT=$(curl -s -X POST "$BASE/oauth2/token" -u "$DEVCID:$DEVSECRET" -d "grant_type=authorization_code&code=$DEVCODE&redirect_uri=$REDIR")
DEVAT=$(echo "$OUT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('access_token',''))")
DEVRT=$(echo "$OUT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('refresh_token',''))")
[ "${#DEVAT}" == "64" ] && [ "${#DEVRT}" == "64" ] && ok "troca do código: access + refresh tokens" || bad "troca do código" "$OUT"
OUT=$(curl -s "$BASE/oauth2/@me" -H "Authorization: Bearer $DEVAT")
expect_eq "@me: username do usuário" "['user']['username']" "usuario_teste"
expect_eq "@me: nome da app" "['app']['name']" "App Teste Dev"
expect_eq "@me: scopes" "['scopes']" "['identify']"
OUT=$(curl -s -X POST "$BASE/oauth2/token" -u "$DEVCID:$DEVSECRET" -d "grant_type=authorization_code&code=$DEVCODE&redirect_uri=$REDIR")
echo "$OUT" | grep -q "invalid_grant" && ok "reuso do mesmo código falha" || bad "reuso do código" "$OUT"
# refresh rotaciona; o refresh antigo morre
OUT=$(curl -s -X POST "$BASE/oauth2/token" -u "$DEVCID:$DEVSECRET" -d "grant_type=refresh_token&refresh_token=$DEVRT")
DEVAT2=$(echo "$OUT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('access_token',''))")
DEVRT2=$(echo "$OUT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('refresh_token',''))")
[ "${#DEVAT2}" == "64" ] && [ "$DEVAT2" != "$DEVAT" ] && ok "refresh rotaciona o access token" || bad "refresh" "$OUT"
OUT=$(curl -s "$BASE/oauth2/@me" -H "Authorization: Bearer $DEVAT2")
expect_eq "@me com o token renovado" "['user']['username']" "usuario_teste"
OUT=$(curl -s -X POST "$BASE/oauth2/token" -u "$DEVCID:$DEVSECRET" -d "grant_type=refresh_token&refresh_token=$DEVRT")
echo "$OUT" | grep -q "invalid_grant" && ok "refresh antigo não vale mais" || bad "refresh antigo" "$OUT"
OUT=$(curl -s "$BASE/oauth2/@me" -H "Authorization: Bearer token-invalido")
echo "$OUT" | grep -q "invalid_token" && ok "@me com token inválido = 401 invalid_token" || bad "@me inválido" "$OUT"
# instalar o bot (round 2: scope identify+bot + group_id) — A é admin do grupo
curl -s -c /tmp/finfo-oauth-cookies.txt "$BASE/oauth2/authorize?client_id=$DEVCID&redirect_uri=$REDIR&response_type=code&scope=identify%20bot&state=bot-estado&group_id=$GID&session=$TOKEN" -o /tmp/finfo-consent.html
grep -q "App Teste Dev" /tmp/finfo-consent.html && grep -q "Cidadela Teste" /tmp/finfo-consent.html && ok "consentimento do bot mostra app + grupo" || bad "consentimento do bot" ""
NONCE=$(grep -o 'name="nonce" value="[^"]*"' /tmp/finfo-consent.html | sed 's/.*value="//; s/"//')
LOC=$(curl -s -b /tmp/finfo-oauth-cookies.txt -o /dev/null -w "%{redirect_url}" -X POST "$BASE/oauth2/authorize" \
  --data-urlencode "client_id=$DEVCID" --data-urlencode "redirect_uri=$REDIR" --data-urlencode "response_type=code" \
  --data-urlencode "scope=identify bot" --data-urlencode "state=bot-estado" --data-urlencode "group_id=$GID" \
  --data-urlencode "session=$TOKEN" --data-urlencode "nonce=$NONCE" --data-urlencode "decision=approve")
case "$LOC" in
  *"$REDIR?code="*"&state=bot-estado"*) ok "aprovar com bot redireciona com code" ;;
  *) bad "aprovar com bot" "$LOC" ;;
esac
act x getState "{\"token\":\"$TOKEN\"}"
python3 -c "
import sys,json
ms=json.load(sys.stdin)['data']['groups'][0]['members']
bots=[m for m in ms if m['id']=='bot-$DEVAPPID']
assert len(bots)==1 and bots[0]['name']=='App Teste Dev' and bots[0]['pawn']=='🤖', ms
" <<<"$OUT" && ok "bot instalado: linha de membro bot-<app> com 🤖 no getState" || bad "bot no getState" "$OUT"
act x listBotGroups "{\"appId\":\"$DEVAPPID\",\"token\":\"$TOKEN\"}"
expect_eq "listBotGroups: 1 grupo" "['data']['groups'].__len__()" "1"
expect_eq "listBotGroups: nome do grupo" "['data']['groups'][0]['name']" "Cidadela Teste"
# token do bot vale no @me como bot
act x rotateBotToken "{\"appId\":\"$DEVAPPID\",\"token\":\"$TOKEN\"}"
DEVBOT=$(has "['data']['botToken']")
[ "${#DEVBOT}" == "64" ] && ok "rotateBotToken: token com 64 chars" || bad "token do bot" "len=${#DEVBOT}"
OUT=$(curl -s "$BASE/oauth2/@me" -H "Authorization: Bearer $DEVBOT")
expect_eq "@me com token do bot: user null" "['user']" "None"
expect_eq "@me com token do bot: bot true" "['bot']" "True"
# regenerar o segredo invalida o antigo (round 3)
act x regenerateDevAppSecret "{\"appId\":\"$DEVAPPID\",\"token\":\"$TOKEN\"}"
DEVSECRET2=$(has "['data']['clientSecret']")
[ "${#DEVSECRET2}" == "64" ] && [ "$DEVSECRET2" != "$DEVSECRET" ] && ok "regenerar segredo: novo segredo diferente" || bad "regenerar segredo" ""
curl -s -c /tmp/finfo-oauth-cookies.txt "$BASE/oauth2/authorize?client_id=$DEVCID&redirect_uri=$REDIR&response_type=code&scope=identify&state=s3&session=$TOKEN" -o /tmp/finfo-consent.html
NONCE=$(grep -o 'name="nonce" value="[^"]*"' /tmp/finfo-consent.html | sed 's/.*value="//; s/"//')
LOC=$(curl -s -b /tmp/finfo-oauth-cookies.txt -o /dev/null -w "%{redirect_url}" -X POST "$BASE/oauth2/authorize" \
  --data-urlencode "client_id=$DEVCID" --data-urlencode "redirect_uri=$REDIR" --data-urlencode "response_type=code" \
  --data-urlencode "scope=identify" --data-urlencode "state=s3" --data-urlencode "session=$TOKEN" \
  --data-urlencode "nonce=$NONCE" --data-urlencode "decision=approve")
DEVCODE3=$(echo "$LOC" | sed -n 's/.*[?&]code=\([^&]*\).*/\1/p')
OUT=$(curl -s -X POST "$BASE/oauth2/token" -u "$DEVCID:$DEVSECRET" -d "grant_type=authorization_code&code=$DEVCODE3&redirect_uri=$REDIR")
echo "$OUT" | grep -q "invalid_client" && ok "segredo antigo não troca mais o código" || bad "segredo antigo" "$OUT"
OUT=$(curl -s -X POST "$BASE/oauth2/token" -u "$DEVCID:$DEVSECRET2" -d "grant_type=authorization_code&code=$DEVCODE3&redirect_uri=$REDIR")
echo "$OUT" | python3 -c "import sys,json; d=json.load(sys.stdin); assert d.get('access_token'), d" && ok "segredo novo troca o código" || bad "segredo novo" "$OUT"
# remover o bot do grupo; apagar a app remove tudo
act x removeBotFromGroup "{\"appId\":\"$DEVAPPID\",\"groupId\":\"$GID\",\"token\":\"$TOKEN\"}"
expect_eq "removeBotFromGroup ok" "['data']['ok']" "True"
act x getState "{\"token\":\"$TOKEN\"}"
python3 -c "
import sys,json
ms=json.load(sys.stdin)['data']['groups'][0]['members']
assert not any(m['id']=='bot-$DEVAPPID' for m in ms), ms
" <<<"$OUT" && ok "bot removido: some do getState" || bad "bot ainda no getState" "$OUT"
act x deleteDevApp "{\"appId\":\"$DEVAPPID\",\"token\":\"$TOKEN\"}"
expect_eq "deleteDevApp ok" "['data']['ok']" "True"
act x getDevApp "{\"appId\":\"$DEVAPPID\",\"token\":\"$TOKEN\"}"
expect_err "app apagada não existe mais" "não encontrada"
act x listDevApps "{\"token\":\"$TOKEN\"}"
expect_eq "listDevApps vazio após apagar" "['data']['apps'].__len__()" "0"
OUT=$(curl -s "$BASE/oauth2/@me" -H "Authorization: Bearer $DEVAT2")
echo "$OUT" | grep -q "invalid_token" && ok "tokens da app apagada morrem no @me" || bad "token após apagar app" "$OUT"

# 26. REST API v1 (Fase 2): Bearer auth, scopes, membership, rate limit
# Tokens da v1 vivem só em variáveis do shell — nunca vão para arquivo
# nem para o log (nunca use `echo $V1AT` etc.).
v1() { # v1 <method> <path> <token|-> [json-body] -> corpo em $OUT, HTTP em $V1HTTP
  local m="$1" p="$2" tok="${3:-}" body="${4:-}"
  local args=(-s -w "\n%{http_code}" -X "$m" "$BASE$p")
  [ -n "$tok" ] && [ "$tok" != "-" ] && args+=(-H "Authorization: Bearer $tok")
  [ -n "$body" ] && args+=(-H 'content-type: application/json' -d "$body")
  local raw; raw=$(curl "${args[@]}")
  V1HTTP="${raw##*$'\n'}"
  OUT="${raw%$'\n'*}"
}
expect_v1_http() { # expect_v1_http <nome> <http-esperado>
  [ "$V1HTTP" == "$2" ] && ok "$1" || bad "$1" "HTTP esperado [$2], veio [$V1HTTP] <- $OUT"
}
expect_v1_err() { # expect_v1_err <nome> <http> <trecho-da-mensagem>
  if [ "$V1HTTP" == "$2" ] && echo "$OUT" | grep -F -q "\"code\":$2" && echo "$OUT" | grep -F -q "$3"; then ok "$1"; else bad "$1" "HTTP=$V1HTTP <- $OUT"; fi
}
oauth_code_v1() { # oauth_code_v1 <scope> <session> [group_id] [client_id] -> imprime o code
  local scope="$1" sess="$2" gid="${3:-}" cid="${4:-$V1CID}"
  local q="client_id=$cid&redirect_uri=$REDIR&response_type=code&scope=$(python3 -c "import urllib.parse,sys; print(urllib.parse.quote(sys.argv[1]))" "$scope")&state=v1-estado&session=$sess"
  [ -n "$gid" ] && q="$q&group_id=$gid"
  curl -s -c /tmp/finfo-oauth-cookies.txt "$BASE/oauth2/authorize?$q" -o /tmp/finfo-consent.html
  local nonce; nonce=$(grep -o 'name="nonce" value="[^"]*"' /tmp/finfo-consent.html | sed 's/.*value="//; s/"//')
  local loc; loc=$(curl -s -b /tmp/finfo-oauth-cookies.txt -o /dev/null -w "%{redirect_url}" -X POST "$BASE/oauth2/authorize" \
    --data-urlencode "client_id=$cid" --data-urlencode "redirect_uri=$REDIR" --data-urlencode "response_type=code" \
    --data-urlencode "scope=$scope" --data-urlencode "state=v1-estado" --data-urlencode "session=$sess" \
    ${gid:+--data-urlencode "group_id=$gid"} \
    --data-urlencode "nonce=$nonce" --data-urlencode "decision=approve")
  echo "$loc" | sed -n 's/.*[?&]code=\([^&]*\).*/\1/p'
}
oauth_exchange_v1() { # oauth_exchange_v1 <code> <secret> -> token json em $OUT
  OUT=$(curl -s -X POST "$BASE/oauth2/token" -u "$V1CID:$2" -d "grant_type=authorization_code&code=$1&redirect_uri=$REDIR")
}
# gateway (descoberta, sem auth) + app nova para a v1
v1 GET /api/v1/gateway -
expect_v1_http "v1 gateway: 200 sem auth" "200"
# Origem http local -> ws:// (wss:// só em origem https, ver getGatewayUrl).
echo "$OUT" | grep -F -q '"url":"ws://' && echo "$OUT" | grep -F -q '/gateway"' && ok "v1 gateway: url ws://.../gateway" || bad "v1 gateway url" "$OUT"
act x createDevApp "{\"name\":\"App Teste API v1\",\"description\":\"App de teste da Fase 2\",\"token\":\"$TOKEN\"}"
V1APPID=$(has "['data']['app']['id']"); V1CID=$(has "['data']['app']['clientId']"); V1SECRET=$(has "['data']['clientSecret']")
[ -n "$V1APPID" ] && ok "v1: createDevApp $V1APPID" || bad "v1 createDevApp" "$OUT"
act x updateDevApp "{\"appId\":\"$V1APPID\",\"redirectUris\":[\"$REDIR\"],\"token\":\"$TOKEN\"}"
expect_eq "v1: redirect URI salvo" "['data']['app']['redirectUris'][0]" "$REDIR"
# token de usuário A com todos os scopes de dados
V1CODE=$(oauth_code_v1 "identify groups.read messages.read messages.write members.read" "$TOKEN")
[ "${#V1CODE}" == "64" ] && ok "v1: código OAuth2 de A" || bad "v1 código de A" "len=${#V1CODE}"
oauth_exchange_v1 "$V1CODE" "$V1SECRET"
V1AT=$(echo "$OUT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('access_token',''))")
V1RT=$(echo "$OUT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('refresh_token',''))")
[ "${#V1AT}" == "64" ] && [ "${#V1RT}" == "64" ] && ok "v1: token de usuário de A" || bad "v1 token de A" "$OUT"
# token só com identify (scope insuficiente para o resto)
V1IDCODE=$(oauth_code_v1 "identify" "$TOKEN")
oauth_exchange_v1 "$V1IDCODE" "$V1SECRET"
V1IDAT=$(echo "$OUT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('access_token',''))")
[ "${#V1IDAT}" == "64" ] && ok "v1: token só-identify" || bad "v1 token identify" "$OUT"
# token de usuário B (membro, não-admin) com os scopes de dados
V1BCODE=$(oauth_code_v1 "identify groups.read messages.read messages.write members.read" "$TOKEN_B")
oauth_exchange_v1 "$V1BCODE" "$V1SECRET"
V1BAT=$(echo "$OUT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('access_token',''))")
[ "${#V1BAT}" == "64" ] && ok "v1: token de usuário de B" || bad "v1 token de B" "$OUT"
# instalar o bot no grupo (A é admin) + token do bot
oauth_code_v1 "identify bot" "$TOKEN" "$GID" > /dev/null
act x getState "{\"token\":\"$TOKEN\"}"
python3 -c "
import sys,json
ms=json.load(sys.stdin)['data']['groups'][0]['members']
bots=[m for m in ms if m['id']=='bot-$V1APPID']
assert len(bots)==1 and bots[0]['pawn']=='🤖', ms
" <<<"$OUT" && ok "v1: bot instalado no grupo" || bad "v1 bot no grupo" "$OUT"
act x rotateBotToken "{\"appId\":\"$V1APPID\",\"token\":\"$TOKEN\"}"
V1BOT=$(has "['data']['botToken']")
[ "${#V1BOT}" == "64" ] && ok "v1: token do bot" || bad "v1 token do bot" "len=${#V1BOT}"
# /users/@me: auth e identidade
v1 GET /api/v1/users/@me -
expect_v1_err "v1 @me sem token = 401" "401" "Authorization"
v1 GET /api/v1/users/@me "token-invalido"
expect_v1_err "v1 @me com token inválido = 401" "401" "inválido"
v1 GET /api/v1/users/@me "$V1AT"
expect_v1_http "v1 @me usuário = 200" "200"
expect_eq "v1 @me: username" "['username']" "usuario_teste"
expect_eq "v1 @me: displayName" "['displayName']" "Usuário Renomeado"
case "$OUT" in *email*) bad "v1 @me vaza e-mail" "$OUT" ;; *) ok "v1 @me: sem e-mail na resposta" ;; esac
v1 GET /api/v1/users/@me "$V1BOT"
expect_eq "v1 @me bot: bot true" "['bot']" "True"
expect_eq "v1 @me bot: id bot-<app>" "['id']" "bot-$V1APPID"
expect_eq "v1 @me bot: username = nome da app" "['username']" "App Teste API v1"
# /users/:id: só quem compartilha um grupo
v1 GET /api/v1/users/$UID_B "$V1AT"
expect_v1_http "v1 GET /users/B (mesmo grupo) = 200" "200"
expect_eq "v1 /users/B: displayName" "['displayName']" "Segundo Usuário"
case "$OUT" in *email*) bad "v1 /users/B vaza e-mail" "$OUT" ;; *) ok "v1 /users/B: sem e-mail" ;; esac
v1 GET /api/v1/users/$UID_A "$V1AT"
expect_eq "v1 /users/A (eu mesmo)" "['username']" "usuario_teste"
v1 GET /api/v1/users/usr-que-nao-existe "$V1AT"
expect_v1_err "v1 /users/inexistente = 404" "404" "não encontrado"
act x registerAccount '{"displayName":"Quinto Usuário","username":"usuario_e","email":"e@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
UID_E=$(curl -s -X POST "$BASE/actions" -H 'content-type: application/json' -d "{\"action\":\"getSession\",\"args\":{\"token\":\"$(has "['data']['token']")\"}}" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['account']['id'])")
v1 GET /api/v1/users/$UID_E "$V1AT"
expect_v1_err "v1 /users/E (sem grupo em comum) = 404" "404" "não encontrado"
# /groups: lista por scope e por identidade
v1 GET /api/v1/groups "$V1IDAT"
expect_v1_err "v1 /groups sem groups.read = 403" "403" "groups.read"
v1 GET /api/v1/groups "$V1AT"
expect_v1_http "v1 /groups usuário = 200" "200"
python3 -c "
import sys,json
gs=json.load(sys.stdin)
assert any(g['id']=='$GID' and g['name']=='Cidadela Teste' for g in gs), gs
assert all(set(g)=={'id','name','icon','isSupreme'} for g in gs), gs
" <<<"$OUT" && ok "v1 /groups: inclui o grupo de A, só campos públicos" || bad "v1 /groups" "$OUT"
v1 GET /api/v1/groups "$V1BOT"
python3 -c "
import sys,json
gs=json.load(sys.stdin)
assert any(g['id']=='$GID' for g in gs), gs
" <<<"$OUT" && ok "v1 /groups bot: inclui o grupo instalado" || bad "v1 /groups bot" "$OUT"
# POST /groups: cria (usuário), bot não pode, nome inválido não pode
v1 POST /api/v1/groups "$V1AT" '{"name":"Grupo via API v1","icon":"🚀"}'
expect_v1_http "v1 POST /groups = 201" "201"
V1GID=$(has "['id']"); V1GCODE=$(has "['inviteCode']")
[ -n "$V1GID" ] && ok "v1: grupo criado $V1GID" || bad "v1 criar grupo" "$OUT"
case "$V1GCODE" in FNF-*) ok "v1: convite do grupo novo com prefixo FNF-";; *) bad "v1 convite do grupo" "$V1GCODE";; esac
v1 POST /api/v1/groups "$V1BOT" '{"name":"Grupo do bot"}'
expect_v1_err "v1 POST /groups como bot = 403" "403" "Bots não podem criar grupos"
v1 POST /api/v1/groups "$V1AT" '{"name":""}'
expect_v1_err "v1 POST /groups sem nome = 400" "400" "1 a 60"
v1 POST /api/v1/groups "$V1AT" "{\"name\":\"$(python3 -c "print('x'*61)")\"}"
expect_v1_err "v1 POST /groups nome com 61 chars = 400" "400" "1 a 60"
# GET /groups/:id: membros veem, bot fora do grupo não
v1 GET /api/v1/groups/$GID "$V1AT"
expect_v1_http "v1 GET /groups/:id = 200" "200"
expect_eq "v1 /groups/:id: memberCount 5 (A,B,C,D + bot)" "['memberCount']" "5"
expect_eq "v1 /groups/:id: inviteCode" "['inviteCode']" "$CODE"
v1 GET /api/v1/groups/$V1GID "$V1BOT"
expect_v1_err "v1 /groups/:id com bot não-instalado = 404" "404" "não encontrado"
# /groups/:id/members: scope members.read + lista com o bot
v1 GET /api/v1/groups/$GID/members "$V1IDAT"
expect_v1_err "v1 /members sem members.read = 403" "403" "members.read"
v1 GET /api/v1/groups/$GID/members "$V1AT"
expect_v1_http "v1 /members = 200" "200"
python3 -c "
import sys,json
ms=json.load(sys.stdin)
bots=[m for m in ms if m['isBot']]
assert len(bots)==1 and bots[0]['id']=='bot-$V1APPID' and bots[0]['pawn']=='🤖', ms
mine=[m for m in ms if m['userId']=='$UID_A']
assert len(mine)==1 and mine[0]['name']=='Usuário Renomeado', ms
assert all('email' not in m for m in ms), ms
" <<<"$OUT" && ok "v1 /members: bot marcado isBot, fundador com userId, sem e-mail" || bad "v1 /members" "$OUT"
# /groups/:id/rooms: listar e criar (só admin; bot e não-admin não)
v1 GET /api/v1/groups/$GID/rooms "$V1AT"
expect_v1_http "v1 /rooms = 200" "200"
python3 -c "
import sys,json
rs=json.load(sys.stdin)
assert any(r['id']=='$RID' and r['name']=='Sala Principal' for r in rs), rs
" <<<"$OUT" && ok "v1 /rooms: inclui a Sala Principal" || bad "v1 /rooms" "$OUT"
v1 POST /api/v1/groups/$GID/rooms "$V1BAT" '{"name":"Sala da B"}'
expect_v1_err "v1 POST /rooms como não-admin = 403" "403" "admin"
v1 POST /api/v1/groups/$GID/rooms "$V1BOT" '{"name":"Sala do bot"}'
expect_v1_err "v1 POST /rooms como bot = 403" "403" "Bots não podem criar salas"
v1 POST /api/v1/groups/$GID/rooms "$V1AT" '{"name":""}'
expect_v1_err "v1 POST /rooms sem nome = 400" "400" "1 a 60"
v1 POST /api/v1/groups/$GID/rooms "$V1AT" '{"name":"Sala via API v1"}'
expect_v1_http "v1 POST /rooms como admin = 201" "201"
V1RID2=$(has "['id']")
[ -n "$V1RID2" ] && ok "v1: sala criada $V1RID2" || bad "v1 criar sala" "$OUT"
# /rooms/:id/messages: listar (ordem cronológica), limit, scopes, não-membro
v1 GET "/api/v1/rooms/$RID/messages" "$V1AT"
expect_v1_http "v1 GET /messages = 200" "200"
python3 -c "
import sys,json
ms=json.load(sys.stdin)
assert len(ms)>0, ms
assert [m['id'] for m in ms]==sorted(m['id'] for m in ms), 'fora de ordem'
assert any(m['text']=='Mensagem da A' for m in ms), ms
assert all(set(m)=={'id','senderId','senderName','pawn','text','image','edited','createdAt','usedPowers'} for m in ms), ms
" <<<"$OUT" && ok "v1 /messages: cronológica, com a msg da A, só campos públicos" || bad "v1 /messages" "$OUT"
v1 GET "/api/v1/rooms/$RID/messages?limit=2" "$V1AT"
expect_eq "v1 /messages?limit=2: 2 itens" ".__len__()" "2"
v1 GET "/api/v1/rooms/$RID/messages?limit=0" "$V1AT"
expect_v1_err "v1 /messages?limit=0 = 400" "400" "1 e 200"
v1 GET "/api/v1/rooms/$RID/messages?limit=201" "$V1AT"
expect_v1_err "v1 /messages?limit=201 = 400" "400" "1 e 200"
v1 GET "/api/v1/rooms/$RID/messages?limit=abc" "$V1AT"
expect_v1_err "v1 /messages?limit=abc = 400" "400" "número inteiro"
v1 GET "/api/v1/rooms/$RID/messages" "$V1IDAT"
expect_v1_err "v1 /messages sem messages.read = 403" "403" "messages.read"
v1 GET "/api/v1/rooms/$RID/messages" "$V1BOT"
expect_v1_http "v1 /messages como bot instalado = 200" "200"
V1NEWROOM=$(curl -s "$BASE/api/v1/groups/$V1GID/rooms" -H "Authorization: Bearer $V1AT" | python3 -c "import sys,json; print(json.load(sys.stdin)[0]['id'])")
v1 GET "/api/v1/rooms/$V1NEWROOM/messages" "$V1BOT"
expect_v1_err "v1 /messages do grupo sem o bot = 404" "404" "não encontrado"
# POST /rooms/:id/messages: usuário, bot, validações
v1 POST "/api/v1/rooms/$RID/messages" "$V1AT" '{"text":"Olá via API v1 (ruby) com power que não possuo"}'
expect_v1_http "v1 POST /messages usuário = 201" "201"
expect_eq "v1 msg usuário: remetente" "['senderName']" "Usuário Renomeado"
expect_eq "v1 msg usuário: senderId" "['senderId']" "mem-$UID_A"
expect_eq "v1 msg usuário: power não possuído fica puro (usedPowers vazio)" "['usedPowers']" "[]"
V1MID_A=$(has "['id']")
v1 POST "/api/v1/rooms/$RID/messages" "$V1BOT" '{"text":"Olá, sou o bot da API v1"}'
expect_v1_http "v1 POST /messages bot = 201" "201"
expect_eq "v1 msg bot: remetente = nome da app" "['senderName']" "App Teste API v1"
expect_eq "v1 msg bot: peão 🤖" "['pawn']" "🤖"
expect_eq "v1 msg bot: senderId" "['senderId']" "bot-$V1APPID"
V1MID_BOT=$(has "['id']")
# a mensagem do bot aparece no chat normal (mesma tabela messages)
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN\"}"
python3 -c "
import sys,json
ms={m['id']: m for m in json.load(sys.stdin)['data']['messages']}
b=ms[$V1MID_BOT]
assert b['senderName']=='App Teste API v1' and b['senderId']=='bot-$V1APPID' and b['authorId'] is None, b
a=ms[$V1MID_A]
assert a['senderName']=='Usuário Renomeado' and a['authorId']=='$UID_A', a
" <<<"$OUT" && ok "v1: msgs da API aparecem no chat normal (bot authorId null, usuário com authorId)" || bad "v1 msgs no chat" "$OUT"
v1 POST "/api/v1/rooms/$RID/messages" "$V1AT" '{}'
expect_v1_err "v1 POST /messages vazio = 400" "400" "Escreva uma mensagem"
v1 POST "/api/v1/rooms/$RID/messages" "$V1AT" "{\"text\":\"$(python3 -c "print('x'*2001)")\"}"
expect_v1_err "v1 POST /messages texto >2000 = 400" "400" "2000 caracteres"
v1 POST "/api/v1/rooms/$RID/messages" "$V1AT" '{"text":"x","image":"data:image/png;base64,!!!"}'
expect_v1_err "v1 POST /messages imagem inválida = 400" "400" "Imagem inválida"
v1 POST "/api/v1/rooms/$RID/messages" "$V1IDAT" '{"text":"sem scope"}'
expect_v1_err "v1 POST /messages sem messages.write = 403" "403" "messages.write"
# DELETE /rooms/:id/messages/:id: autor, admin, bot (só a própria)
v1 POST "/api/v1/rooms/$RID/messages" "$V1BAT" '{"text":"Mensagem da B via API v1"}'
V1MID_B=$(has "['id']")
v1 DELETE "/api/v1/rooms/$RID/messages/$V1MID_B" "$V1AT"
expect_v1_http "v1 DELETE msg da B por A (admin) = 200" "200"
expect_eq "v1 DELETE admin: ok" "['ok']" "True"
v1 POST "/api/v1/rooms/$RID/messages" "$V1BAT" '{"text":"Mensagem da B 2 via API v1"}'
V1MID_B2=$(has "['id']")
v1 DELETE "/api/v1/rooms/$RID/messages/$V1MID_B2" "$V1BAT"
expect_eq "v1 DELETE msg própria por B: ok" "['ok']" "True"
v1 POST "/api/v1/rooms/$RID/messages" "$V1AT" '{"text":"Mensagem da A 2 via API v1"}'
V1MID_A2=$(has "['id']")
v1 DELETE "/api/v1/rooms/$RID/messages/$V1MID_A2" "$V1BAT"
expect_v1_err "v1 DELETE msg de A por B (não-autor, não-admin) = 403" "403" "Só quem escreveu"
v1 DELETE "/api/v1/rooms/$RID/messages/$V1MID_A2" "$V1BOT"
expect_v1_err "v1 DELETE msg de A pelo bot = 403" "403" "próprias mensagens"
v1 DELETE "/api/v1/rooms/$RID/messages/$V1MID_BOT" "$V1BOT"
expect_eq "v1 DELETE msg própria do bot: ok" "['ok']" "True"
v1 DELETE "/api/v1/rooms/$RID/messages/$V1MID_A2" "$V1AT"
expect_eq "v1 DELETE msg própria de A: ok" "['ok']" "True"
v1 DELETE "/api/v1/rooms/$RID/messages/$V1MID_A2" "$V1AT"
expect_v1_err "v1 DELETE msg já apagada = 404" "404" "não encontrada"
v1 DELETE "/api/v1/rooms/$RID/messages/$V1MID_A" "$V1AT"
expect_eq "v1 DELETE msg (ruby) de A: ok" "['ok']" "True"
# rate limit: token novo (via refresh) só para este teste — 120/min
OUT=$(curl -s -X POST "$BASE/oauth2/token" -u "$V1CID:$V1SECRET" -d "grant_type=refresh_token&refresh_token=$V1RT")
V1RLAT=$(echo "$OUT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('access_token',''))")
[ "${#V1RLAT}" == "64" ] && ok "v1: token novo para o teste de rate limit" || bad "v1 token rate limit" "$OUT"
RL_LAST=""; RL_429=0
for i in $(seq 1 121); do
  RL_CODE=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/v1/users/@me" -H "Authorization: Bearer $V1RLAT")
  [ "$RL_CODE" == "429" ] && RL_429=$((RL_429+1))
  RL_LAST="$RL_CODE"
done
[ "$RL_LAST" == "429" ] && [ "$RL_429" == "1" ] && ok "v1 rate limit: 121ª chamada = 429 (só 1 bloqueio)" || bad "v1 rate limit" "última=$RL_LAST bloqueios=$RL_429"
RL_HEADERS=$(curl -s -D - -o /dev/null "$BASE/api/v1/users/@me" -H "Authorization: Bearer $V1RLAT")
echo "$RL_HEADERS" | grep -qi "retry-after" && ok "v1 rate limit: 429 traz Retry-After" || bad "v1 Retry-After" "$RL_HEADERS"

# 27. Gateway + slash commands (Fase 3): opcodes, eventos, registro de
# comandos, invocação, callback (resposta, efêmero, adiado, erros) e o
# ping-bot de exemplo de ponta a ponta. Tokens vivem só em variáveis
# do shell — nunca vão para arquivo nem para o log.
P3ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# app nova para o ping-bot + token do bot + instalação no grupo
act x createDevApp "{\"name\":\"App Ping Bot\",\"description\":\"App de teste da Fase 3\",\"token\":\"$TOKEN\"}"
PINGAPPID=$(has "['data']['app']['id']"); PINGCID=$(has "['data']['app']['clientId']")
[ -n "$PINGAPPID" ] && ok "p3: createDevApp ping-bot $PINGAPPID" || bad "p3 createDevApp" "$OUT"
act x updateDevApp "{\"appId\":\"$PINGAPPID\",\"redirectUris\":[\"$REDIR\"],\"token\":\"$TOKEN\"}"
expect_eq "p3: redirect URI do ping-bot salvo" "['data']['app']['redirectUris'][0]" "$REDIR"
act x rotateBotToken "{\"appId\":\"$PINGAPPID\",\"token\":\"$TOKEN\"}"
PINGBOT=$(has "['data']['botToken']")
[ "${#PINGBOT}" == "64" ] && ok "p3: token do bot do ping-bot" || bad "p3 token do bot" "len=${#PINGBOT}"
# O teste de refresh da §26 rotacionou (apagou) o V1AT: um token novo
# de usuário A, com os scopes de dados, para os testes daqui em diante.
P3CODE=$(oauth_code_v1 "identify groups.read messages.read messages.write members.read" "$TOKEN")
oauth_exchange_v1 "$P3CODE" "$V1SECRET"
P3AT=$(echo "$OUT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('access_token',''))")
[ "${#P3AT}" == "64" ] && ok "p3: token de usuário novo de A" || bad "p3 token de A" "$OUT"
oauth_code_v1 "identify bot" "$TOKEN" "$GID" "$PINGCID" > /dev/null
act x getState "{\"token\":\"$TOKEN\"}"
python3 -c "
import sys,json
ms=json.load(sys.stdin)['data']['groups'][0]['members']
bots=[m for m in ms if m['id']=='bot-$PINGAPPID']
assert len(bots)==1 and bots[0]['pawn']=='🤖', ms
" <<<"$OUT" && ok "p3: bot do ping-bot instalado no grupo" || bad "p3 bot no grupo" "$OUT"
# registro de comandos: ok, inválidos, upsert, limites
act x registerDevAppCommand "{\"appId\":\"$PINGAPPID\",\"name\":\"ping\",\"description\":\"Responde Pong!\",\"token\":\"$TOKEN\"}"
PINGCMDID=$(has "['data']['command']['id']")
[ -n "$PINGCMDID" ] && ok "p3: /ping registrado $PINGCMDID" || bad "p3 registrar ping" "$OUT"
expect_eq "p3: /ping nome" "['data']['command']['name']" "ping"
act x registerDevAppCommand "{\"appId\":\"$PINGAPPID\",\"name\":\"Ping\",\"description\":\"maiúsculo\",\"token\":\"$TOKEN\"}"
expect_err "p3: nome maiúsculo rejeitado" "Nome de comando inválido"
act x registerDevAppCommand "{\"appId\":\"$PINGAPPID\",\"name\":\"com espaco\",\"description\":\"com espaço\",\"token\":\"$TOKEN\"}"
expect_err "p3: nome com espaço rejeitado" "Nome de comando inválido"
act x registerDevAppCommand "{\"appId\":\"$PINGAPPID\",\"name\":\"semdesc\",\"description\":\"\",\"token\":\"$TOKEN\"}"
expect_err "p3: descrição vazia rejeitada" "description"
act x registerDevAppCommand "{\"appId\":\"$PINGAPPID\",\"name\":\"bad\",\"description\":\"tipo ruim\",\"options\":[{\"name\":\"x\",\"description\":\"x\",\"type\":8}],\"token\":\"$TOKEN\"}"
expect_err "p3: tipo de opção inválido rejeitado" "Tipo de opção inválido"
BIGARGS=$(PINGAPPID="$PINGAPPID" TOK="$TOKEN" python3 -c "
import json,os
opts=[{'name':f'o{i}','description':'d','type':3} for i in range(26)]
print(json.dumps({'appId':os.environ['PINGAPPID'],'name':'big','description':'muitas opções','options':opts,'token':os.environ['TOK']}))
")
act x registerDevAppCommand "$BIGARGS"
expect_err "p3: mais de 25 opções rejeitado" "no máximo 25"
act x registerDevAppCommand "{\"appId\":\"$PINGAPPID\",\"name\":\"ping\",\"description\":\"Responde Pong! (atualizado)\",\"token\":\"$TOKEN\"}"
expect_eq "p3: upsert pelo nome mantém o id" "['data']['command']['id']" "$PINGCMDID"
expect_eq "p3: upsert atualiza a descrição" "['data']['command']['description']" "Responde Pong! (atualizado)"
act x registerDevAppCommand "{\"appId\":\"$PINGAPPID\",\"name\":\"ping-eph\",\"description\":\"Responde só para você\",\"token\":\"$TOKEN\"}"
[ -n "$(has "['data']['command']['id']")" ] && ok "p3: /ping-eph registrado" || bad "p3 registrar ping-eph" "$OUT"
act x registerDevAppCommand "{\"appId\":\"$PINGAPPID\",\"name\":\"ping-slow\",\"description\":\"Responde com atraso\",\"token\":\"$TOKEN\"}"
[ -n "$(has "['data']['command']['id']")" ] && ok "p3: /ping-slow registrado" || bad "p3 registrar ping-slow" "$OUT"
act x listDevAppCommands "{\"appId\":\"$PINGAPPID\",\"token\":\"$TOKEN\"}"
expect_eq "p3: listDevAppCommands traz 3" "['data']['commands'].__len__()" "3"
act x listDevAppCommands "{\"appId\":\"$PINGAPPID\",\"token\":\"$TOKEN_B\"}"
expect_err "p3: listDevAppCommands de outro dono rejeitado" "Só o dono"
# apagar: temporário, por não-dono, e apagar de novo
act x registerDevAppCommand "{\"appId\":\"$PINGAPPID\",\"name\":\"temp\",\"description\":\"temporário\",\"token\":\"$TOKEN\"}"
TEMPCMD=$(has "['data']['command']['id']")
act x deleteDevAppCommand "{\"appId\":\"$PINGAPPID\",\"commandId\":\"$TEMPCMD\",\"token\":\"$TOKEN_B\"}"
expect_err "p3: apagar comando de outro dono rejeitado" "Só o dono"
act x deleteDevAppCommand "{\"appId\":\"$PINGAPPID\",\"commandId\":\"$TEMPCMD\",\"token\":\"$TOKEN\"}"
expect_eq "p3: deleteDevAppCommand ok" "['data']['ok']" "True"
act x deleteDevAppCommand "{\"appId\":\"$PINGAPPID\",\"commandId\":\"$TEMPCMD\",\"token\":\"$TOKEN\"}"
expect_err "p3: apagar comando já apagado rejeitado" "não encontrado"
act x listDevAppCommands "{\"appId\":\"$PINGAPPID\",\"token\":\"$TOKEN\"}"
expect_eq "p3: listDevAppCommands volta a 3" "['data']['commands'].__len__()" "3"
# comandos do grupo: membro vê, não-membro não
act x listGroupCommands "{\"groupId\":\"$GID\",\"token\":\"$TOKEN_B\"}"
python3 -c "
import sys,json
cs=json.load(sys.stdin)['data']['commands']
ping=[c for c in cs if c['name']=='ping']
assert len(ping)==1 and ping[0]['appName']=='App Ping Bot' and ping[0]['appId']=='$PINGAPPID', cs
assert len(cs)==3, cs
" <<<"$OUT" && ok "p3: listGroupCommands traz os 3 comandos com appName" || bad "p3 listGroupCommands" "$OUT"
act x loginAccount '{"identifier":"usuario_e","password":"senha123"}'
TOKEN_E=$(has "['data']['token']")
act x listGroupCommands "{\"groupId\":\"$GID\",\"token\":\"$TOKEN_E\"}"
expect_err "p3: listGroupCommands de não-membro rejeitado" "não é membro"
# gateway: url, Hello + Ready, token inválido, MESSAGE_CREATE, resume
WSURL=$(curl -s "$BASE/api/v1/gateway" | python3 -c "import sys,json; print(json.load(sys.stdin)['url'])")
case "$WSURL" in ws://*/gateway) ok "p3: gateway url $WSURL";; *) bad "p3 gateway url" "$WSURL";; esac
node "$P3ROOT/test-gateway.mjs" "$WSURL" "$PINGBOT" ready > /tmp/finfo-gw-ready.log 2>&1
if [ "$?" == "0" ] && grep -q "READY" /tmp/finfo-gw-ready.log && grep -q "HELLO" /tmp/finfo-gw-ready.log && grep -q "$GID" /tmp/finfo-gw-ready.log; then ok "p3: gateway Hello + Identify + Ready (grupo listado)"; else bad "p3 gateway ready" "$(cat /tmp/finfo-gw-ready.log)"; fi
node "$P3ROOT/test-gateway.mjs" "$WSURL" "token-invalido" invalid > /tmp/finfo-gw-inv.log 2>&1
if [ "$?" == "0" ] && grep -q "INVALID_SESSION" /tmp/finfo-gw-inv.log; then ok "p3: gateway token inválido = op 9"; else bad "p3 gateway invalid" "$(cat /tmp/finfo-gw-inv.log)"; fi
node "$P3ROOT/test-gateway.mjs" "$WSURL" "$PINGBOT" message > /tmp/finfo-gw-msg.log 2>&1 &
GW_PID=$!
sleep 1
v1 POST "/api/v1/rooms/$RID/messages" "$P3AT" '{"text":"Mensagem para o gateway"}'
expect_v1_http "p3: msg postada via API para o gateway" "201"
GW_OK=0
for i in $(seq 1 24); do grep -q "MESSAGE_CREATE" /tmp/finfo-gw-msg.log && { GW_OK=1; break; }; sleep 0.5; done
if [ "$GW_OK" == "1" ] && grep -F -q "Mensagem para o gateway" /tmp/finfo-gw-msg.log; then ok "p3: gateway MESSAGE_CREATE chega com o texto"; else bad "p3 gateway MESSAGE_CREATE" "$(cat /tmp/finfo-gw-msg.log)"; fi
wait $GW_PID 2>/dev/null
node "$P3ROOT/test-gateway.mjs" "$WSURL" "$PINGBOT" resume > /tmp/finfo-gw-resume.log 2>&1
if [ "$?" == "0" ] && grep -q "RESUMED" /tmp/finfo-gw-resume.log; then ok "p3: gateway resume reanexa a sessão"; else bad "p3 gateway resume" "$(cat /tmp/finfo-gw-resume.log)"; fi
# invocar sem bot conectado e comando inexistente
act x registerDevAppCommand "{\"appId\":\"$V1APPID\",\"name\":\"solo\",\"description\":\"Sem bot conectado\",\"token\":\"$TOKEN\"}"
act x runAppCommand "{\"token\":\"$TOKEN\",\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"commandName\":\"solo\"}"
expect_err "p3: invocar sem bot conectado = erro claro" "O bot não está conectado ao gateway."
act x runAppCommand "{\"token\":\"$TOKEN\",\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"commandName\":\"naoexiste\"}"
expect_err "p3: comando inexistente rejeitado" "não encontrado neste grupo"
act x runAppCommand "{\"token\":\"$TOKEN_B\",\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"commandName\":\"ping\"}"
expect_err "p3: invocar sem bot conectado (ping) = erro claro" "O bot não está conectado ao gateway."
# ping-bot de ponta a ponta
FINFO_URL="$BASE" FINFO_BOT_TOKEN="$PINGBOT" FINFO_APP_ID="$PINGAPPID" node "$P3ROOT/examples/ping-bot/index.mjs" > /tmp/finfo-pingbot.log 2>&1 &
PINGBOT_PID=$!
BOT_OK=0
for i in $(seq 1 20); do grep -q "pronto!" /tmp/finfo-pingbot.log && { BOT_OK=1; break; }; sleep 0.5; done
[ "$BOT_OK" == "1" ] && ok "p3: ping-bot conectado e pronto" || bad "p3 ping-bot pronto" "$(cat /tmp/finfo-pingbot.log)"
act x runAppCommand "{\"token\":\"$TOKEN\",\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"commandName\":\"ping\"}"
expect_eq "p3: runAppCommand /ping: appId" "['data']['interaction']['appId']" "$PINGAPPID"
INT_PING=$(has "['data']['interaction']['id']")
case "$INT_PING" in int-*) ok "p3: runAppCommand devolve interaction int-...";; *) bad "p3 interaction id" "$INT_PING";; esac
PONG_OK=0
for i in $(seq 1 20); do
  act x listMessages "{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN\"}"
  echo "$OUT" | grep -F -q "Pong!" && { PONG_OK=1; break; }
  sleep 0.5
done
[ "$PONG_OK" == "1" ] && ok "p3: ping-bot responde Pong! no chat" || bad "p3 Pong no chat" "$OUT"
grep -q "INTERACTION_CREATE /ping" /tmp/finfo-pingbot.log && ok "p3: ping-bot recebeu INTERACTION_CREATE" || bad "p3 bot log" "$(cat /tmp/finfo-pingbot.log)"
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN\"}"
python3 -c "
import sys,json
ms=json.load(sys.stdin)['data']['messages']
pong=[m for m in ms if m['text']=='Pong! 🏓']
assert len(pong)==1 and pong[0]['senderId']=='bot-$PINGAPPID' and pong[0]['authorId'] is None, ms
" <<<"$OUT" && ok "p3: Pong! é do bot (senderId bot-<app>, authorId null)" || bad "p3 Pong remetente" "$OUT"
# efêmero: só quem invocou vê
act x runAppCommand "{\"token\":\"$TOKEN\",\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"commandName\":\"ping-eph\"}"
EPH_OK=0
for i in $(seq 1 20); do
  act x listMessages "{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN\"}"
  echo "$OUT" | grep -F -q "Pong secreto" && { EPH_OK=1; break; }
  sleep 0.5
done
[ "$EPH_OK" == "1" ] && ok "p3: efêmero visível para quem invocou" || bad "p3 efêmero para A" "$OUT"
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN_B\"}"
case "$OUT" in *"Pong secreto"*) bad "p3 efêmero: B não deveria ver (listMessages)" "$OUT";; *) ok "p3: efêmero invisível para B no listMessages";; esac
v1 GET "/api/v1/rooms/$RID/messages?limit=200" "$V1BAT"
case "$OUT" in *"Pong secreto"*) bad "p3 efêmero: B não deveria ver (API v1)" "$OUT";; *) ok "p3: efêmero invisível para B na API v1";; esac
v1 GET "/api/v1/rooms/$RID/messages?limit=200" "$P3AT"
case "$OUT" in *"Pong secreto"*) ok "p3: efêmero visível para A na API v1";; *) bad "p3 efêmero para A na v1" "$OUT";; esac
# adiado: type 5 e depois type 4 posta uma vez; o segundo type 4 falha
act x runAppCommand "{\"token\":\"$TOKEN\",\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"commandName\":\"ping-slow\"}"
INT_SLOW=$(has "['data']['interaction']['id']")
SLOW_OK=0
for i in $(seq 1 20); do
  act x listMessages "{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN\"}"
  echo "$OUT" | grep -F -q "Pong devagar" && { SLOW_OK=1; break; }
  sleep 0.5
done
[ "$SLOW_OK" == "1" ] && ok "p3: adiado responde depois (Pong devagar no chat)" || bad "p3 Pong devagar" "$OUT"
v1 POST "/api/v1/interactions/$INT_SLOW/callback" "$PINGBOT" '{"type":4,"data":{"content":"de novo"}}'
expect_v1_err "p3: segundo type 4 na mesma interação = 400" "400" "já foi respondida"
# callback: token de outra app = 403; token de usuário = 403; expirada = 410
act x registerDevAppCommand "{\"appId\":\"$PINGAPPID\",\"name\":\"noop\",\"description\":\"O bot ignora\",\"token\":\"$TOKEN\"}"
act x runAppCommand "{\"token\":\"$TOKEN\",\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"commandName\":\"noop\"}"
INT_NOOP=$(has "['data']['interaction']['id']")
case "$INT_NOOP" in int-*) ok "p3: interação /noop criada";; *) bad "p3 noop id" "$INT_NOOP";; esac
v1 POST "/api/v1/interactions/$INT_NOOP/callback" "$V1BOT" '{"type":4,"data":{"content":"x"}}'
expect_v1_err "p3: callback com token de outra app = 403" "403" "outra aplicação"
v1 POST "/api/v1/interactions/$INT_NOOP/callback" "$P3AT" '{"type":4,"data":{"content":"x"}}'
expect_v1_err "p3: callback com token de usuário = 403" "403" "Só o bot"
v1 POST "/api/v1/interactions/int-que-nao-existe/callback" "$PINGBOT" '{"type":4,"data":{"content":"x"}}'
expect_v1_err "p3: callback de interação inexistente = 404" "404" "não encontrada"
python3 -c "
import sqlite3, sys
c=sqlite3.connect('$DB')
c.execute('update dev_interactions set expires_at=1 where id=?', ('$INT_NOOP',))
c.commit()
n=c.execute('select count(*) from dev_interactions where id=? and expires_at=1', ('$INT_NOOP',)).fetchone()[0]
print('expirada:', n)
sys.exit(0 if n == 1 else 1)
" || bad "p3: expirar interação no banco de teste" "o UPDATE não achou $INT_NOOP em $DB"
v1 POST "/api/v1/interactions/$INT_NOOP/callback" "$PINGBOT" '{"type":4,"data":{"content":"tarde demais"}}'
expect_v1_err "p3: callback de interação expirada = 410" "410" "expirada"
kill $PINGBOT_PID 2>/dev/null; wait $PINGBOT_PID 2>/dev/null

# 28. Activities + Rich Presence (Fase 4): registro de atividade no
# portal, lançamento (só membros de grupos com o bot), SDK servido,
# POST/GET/DELETE de presença, presença na lista de membros e
# PRESENCE_UPDATE no gateway.
# token de usuário de E (não-membro do grupo) com scopes de dados
ECODE=$(oauth_code_v1 "identify groups.read members.read" "$TOKEN_E")
oauth_exchange_v1 "$ECODE" "$V1SECRET"
V1EAT=$(echo "$OUT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('access_token',''))")
[ "${#V1EAT}" == "64" ] && ok "p4: token de usuário de E" || bad "p4 token de E" "$OUT"
# registrar atividade: ok, URLs inválidas, nome longo, não-dono, upsert
act x registerDevAppActivity "{\"appId\":\"$V1APPID\",\"name\":\"Jogo da Velha\",\"description\":\"Velha de exemplo\",\"url\":\"https://exemplo.com/velha/\",\"token\":\"$TOKEN\"}"
ACTID=$(has "['data']['activity']['id']")
[ -n "$ACTID" ] && ok "p4: registerDevAppActivity $ACTID" || bad "p4 registrar atividade" "$OUT"
expect_eq "p4: atividade nome" "['data']['activity']['name']" "Jogo da Velha"
act x registerDevAppActivity "{\"appId\":\"$V1APPID\",\"name\":\"http-publico\",\"url\":\"http://example.com/velha/\",\"token\":\"$TOKEN\"}"
expect_err "p4: URL http em host público rejeitada" "URL da atividade inválida"
act x registerDevAppActivity "{\"appId\":\"$V1APPID\",\"name\":\"ftp\",\"url\":\"ftp://example.com/velha/\",\"token\":\"$TOKEN\"}"
expect_err "p4: URL ftp rejeitada" "URL da atividade inválida"
act x registerDevAppActivity "{\"appId\":\"$V1APPID\",\"name\":\"$(python3 -c "print('x'*61)")\",\"url\":\"https://exemplo.com/velha/\",\"token\":\"$TOKEN\"}"
expect_err "p4: nome com 61 chars rejeitado" "60"
act x registerDevAppActivity "{\"appId\":\"$V1APPID\",\"name\":\"de-outro\",\"url\":\"https://exemplo.com/velha/\",\"token\":\"$TOKEN_B\"}"
expect_err "p4: registrar atividade de outro dono rejeitado" "Só o dono"
act x registerDevAppActivity "{\"appId\":\"$V1APPID\",\"name\":\"Jogo da Velha\",\"url\":\"https://exemplo.com/velha-v2/\",\"token\":\"$TOKEN\"}"
expect_eq "p4: upsert pelo nome mantém o id" "['data']['activity']['id']" "$ACTID"
expect_eq "p4: upsert atualiza a URL" "['data']['activity']['url']" "https://exemplo.com/velha-v2/"
act x listDevAppActivities "{\"appId\":\"$V1APPID\",\"token\":\"$TOKEN\"}"
expect_eq "p4: listDevAppActivities traz 1" "['data']['activities'].__len__()" "1"
act x listDevAppActivities "{\"appId\":\"$V1APPID\",\"token\":\"$TOKEN_B\"}"
expect_err "p4: listDevAppActivities de outro dono rejeitado" "Só o dono"
# atividades do grupo: membro vê, não-membro não, grupo sem bot vazio
act x listGroupActivities "{\"groupId\":\"$GID\",\"token\":\"$TOKEN_B\"}"
python3 -c "
import sys,json
aa=json.load(sys.stdin)['data']['activities']
assert len(aa)==1 and aa[0]['name']=='Jogo da Velha' and aa[0]['appName']=='App Teste API v1' and aa[0]['url']=='https://exemplo.com/velha-v2/', aa
" <<<"$OUT" && ok "p4: listGroupActivities traz a atividade com appName" || bad "p4 listGroupActivities" "$OUT"
act x listGroupActivities "{\"groupId\":\"$GID\",\"token\":\"$TOKEN_E\"}"
expect_err "p4: listGroupActivities de não-membro rejeitado" "não é membro"
act x listGroupActivities "{\"groupId\":\"$V1GID\",\"token\":\"$TOKEN\"}"
expect_eq "p4: grupo sem bot: lista de atividades vazia" "['data']['activities'].__len__()" "0"
# SDK servido em /activity-sdk.js
OUT=$(curl -s "$BASE/activity-sdk.js")
if echo "$OUT" | grep -q "FinfoActivity" && echo "$OUT" | grep -q "postMessage" && echo "$OUT" | grep -q "getContext"; then ok "p4: /activity-sdk.js serve o SDK (FinfoActivity + getContext)"; else bad "p4 activity-sdk.js" "$(echo "$OUT" | head -c 200)"; fi
# presença REST: definir, ler de volta, grupo, membros, validações
v1 POST /api/v1/users/@me/presence "$P3AT" '{"name":"Jogo da Velha","details":"Você 2 × 1 FinFo","state":"Jogando"}'
expect_v1_http "p4: POST presença = 200" "200"
expect_eq "p4: POST presença devolve o nome" "['presence']['name']" "Jogo da Velha"
expect_eq "p4: POST presença devolve details" "['presence']['details']" "Você 2 × 1 FinFo"
v1 GET /api/v1/users/@me/presence "$P3AT"
expect_v1_http "p4: GET minha presença = 200" "200"
expect_eq "p4: GET presença de volta" "['presence']['name']" "Jogo da Velha"
v1 GET "/api/v1/groups/$GID/presence" "$V1BAT"
expect_v1_http "p4: GET presença do grupo = 200" "200"
python3 -c "
import sys,json
ps=json.load(sys.stdin)
assert any(p['user_id']=='$UID_A' and p['presence']['name']=='Jogo da Velha' and p['member_id']=='mem-$UID_A' for p in ps), ps
" <<<"$OUT" && ok "p4: presença do grupo traz A com member_id" || bad "p4 presença do grupo" "$OUT"
v1 GET "/api/v1/groups/$GID/members" "$V1BAT"
python3 -c "
import sys,json
ms=json.load(sys.stdin)
mine=[m for m in ms if m['userId']=='$UID_A']
assert len(mine)==1 and mine[0].get('presence') and mine[0]['presence']['name']=='Jogo da Velha', ms
bots=[m for m in ms if m['isBot']]
assert all(m.get('presence') is None for m in bots), ms
" <<<"$OUT" && ok "p4: /members traz a presença de A e null no bot" || bad "p4 /members presença" "$OUT"
v1 POST /api/v1/users/@me/presence "$P3AT" "{\"name\":\"$(python3 -c "print('x'*129)")\"}"
expect_v1_err "p4: POST presença com nome >128 = 400" "400" "128 caracteres"
v1 POST /api/v1/users/@me/presence "$P3AT" '{"details":"sem nome"}'
expect_v1_err "p4: POST presença sem name = 400" "400" "name é obrigatório"
v1 POST /api/v1/users/@me/presence "$V1BOT" '{"name":"Bot jogando"}'
expect_v1_err "p4: POST presença como bot = 403" "403" "token de usuário"
v1 GET "/api/v1/groups/$GID/presence" "$V1IDAT"
expect_v1_err "p4: GET presença do grupo sem members.read = 403" "403" "members.read"
v1 GET "/api/v1/groups/$GID/presence" "$V1EAT"
expect_v1_err "p4: GET presença do grupo como não-membro = 404" "404" "não encontrado"
v1 GET /api/v1/users/@me/presence -
expect_v1_err "p4: GET presença sem token = 401" "401" "Authorization"
# gateway: PRESENCE_UPDATE chega a quem está conectado no grupo
node "$P3ROOT/test-gateway.mjs" "$WSURL" "$P3AT" presence > /tmp/finfo-gw-pres.log 2>&1 &
GW_PRES_PID=$!
PRES_READY=0
for i in $(seq 1 20); do grep -q "READY" /tmp/finfo-gw-pres.log && { PRES_READY=1; break; }; sleep 0.5; done
[ "$PRES_READY" == "1" ] && ok "p4: gateway cliente de presença conectado (READY)" || bad "p4 gateway presença READY" "$(cat /tmp/finfo-gw-pres.log)"
v1 POST /api/v1/users/@me/presence "$P3AT" '{"name":"Presença Gateway","details":"teste","state":"Jogando"}'
expect_v1_http "p4: POST presença para o gateway = 200" "200"
PRES_OK=0
for i in $(seq 1 24); do grep -q "PRESENCE_UPDATE" /tmp/finfo-gw-pres.log && { PRES_OK=1; break; }; sleep 0.5; done
if [ "$PRES_OK" == "1" ] && grep -F -q "Presença Gateway" /tmp/finfo-gw-pres.log && grep -F -q "user=$UID_A" /tmp/finfo-gw-pres.log; then ok "p4: gateway PRESENCE_UPDATE chega com o nome e o usuário"; else bad "p4 gateway PRESENCE_UPDATE" "$(cat /tmp/finfo-gw-pres.log)"; fi
wait $GW_PRES_PID 2>/dev/null
# limpar: POST vazio, POST sem corpo e DELETE
v1 POST /api/v1/users/@me/presence "$P3AT" '{}'
expect_v1_http "p4: POST presença vazia = 200" "200"
expect_eq "p4: POST vazio limpa a presença" "['presence']" "None"
v1 GET /api/v1/users/@me/presence "$P3AT"
expect_eq "p4: GET após limpar = null" "['presence']" "None"
v1 GET "/api/v1/groups/$GID/presence" "$V1BAT"
expect_eq "p4: presença do grupo vazia após limpar" ".__len__()" "0"
v1 POST /api/v1/users/@me/presence "$P3AT" '{"name":"De novo"}'
expect_eq "p4: presença definida de novo" "['presence']['name']" "De novo"
v1 POST /api/v1/users/@me/presence "$P3AT"
expect_v1_http "p4: POST presença sem corpo = 200" "200"
expect_eq "p4: POST sem corpo limpa a presença" "['presence']" "None"
v1 POST /api/v1/users/@me/presence "$P3AT" '{"name":"Para o DELETE"}'
expect_eq "p4: presença definida para o DELETE" "['presence']['name']" "Para o DELETE"
v1 DELETE /api/v1/users/@me/presence "$P3AT"
expect_v1_http "p4: DELETE presença = 200" "200"
expect_eq "p4: DELETE limpa a presença" "['presence']" "None"
# action setMyPresence + presença no getState (lista de membros do cliente)
act x setMyPresence "{\"name\":\"Jogo da Velha\",\"details\":\"Você 2 × 1 FinFo\",\"token\":\"$TOKEN\"}"
expect_eq "p4: setMyPresence devolve a presença" "['data']['presence']['name']" "Jogo da Velha"
act x getState "{\"token\":\"$TOKEN\"}"
python3 -c "
import sys,json
ms=json.load(sys.stdin)['data']['groups'][0]['members']
mine=[m for m in ms if m.get('isSelf')]
assert len(mine)==1 and mine[0].get('presence') and mine[0]['presence']['name']=='Jogo da Velha', ms
" <<<"$OUT" && ok "p4: getState traz a presença na lista de membros" || bad "p4 getState presença" "$OUT"
act x setMyPresence "{\"token\":\"$TOKEN\"}"
expect_eq "p4: setMyPresence vazio limpa" "['data']['presence']" "None"
# apagar atividade: ok, de novo rejeitado, lista vazia
act x deleteDevAppActivity "{\"appId\":\"$V1APPID\",\"activityId\":\"$ACTID\",\"token\":\"$TOKEN\"}"
expect_eq "p4: deleteDevAppActivity ok" "['data']['ok']" "True"
act x deleteDevAppActivity "{\"appId\":\"$V1APPID\",\"activityId\":\"$ACTID\",\"token\":\"$TOKEN\"}"
expect_err "p4: apagar atividade já apagada rejeitado" "não encontrada"
act x listDevAppActivities "{\"appId\":\"$V1APPID\",\"token\":\"$TOKEN\"}"
expect_eq "p4: listDevAppActivities vazio após apagar" "['data']['activities'].__len__()" "0"

# 29. excluir grupo (só admin) + permissão de editar tags
# A é fundador/admin do grupo (GID); B, C e D são membros comuns. O bot
# da §25 também é membro — por isso as checagens usam o nome, não a
# posição na lista.
act x getState "{\"token\":\"$TOKEN_A\"}"
ADMIN_TAG=$(python3 -c "import sys,json; g=[g for g in json.load(sys.stdin)['data']['groups'] if g['id']=='$GID'][0]; print([t['id'] for t in g['tags'] if t['name']=='Admin'][0])" <<<"$OUT")
VIP_TAG=$(python3 -c "import sys,json; g=[g for g in json.load(sys.stdin)['data']['groups'] if g['id']=='$GID'][0]; print([t['id'] for t in g['tags'] if t['name']=='VIP'][0])" <<<"$OUT")
MID_C=$(python3 -c "import sys,json; g=[g for g in json.load(sys.stdin)['data']['groups'] if g['id']=='$GID'][0]; print([m['id'] for m in g['members'] if m['name']=='Terceiro Usuário'][0])" <<<"$OUT")
[ -n "$ADMIN_TAG" ] && [ -n "$VIP_TAG" ] && [ -n "$MID_C" ] && ok "ids p29: admin/vip/C ($ADMIN_TAG / $VIP_TAG / $MID_C)" || bad "ids p29" "$OUT"
# B, sem permissão: não cria, não atribui, não apaga tag, não concede
act x createTag "{\"groupId\":\"$GID\",\"name\":\"Sem Permissão\",\"color\":\"sky\",\"token\":\"$TOKEN_B\"}"
expect_err "B sem permissão não cria tag" "Só o admin ou quem tem permissão"
act x toggleMemberTag "{\"groupId\":\"$GID\",\"memberId\":\"$SID_B\",\"tagId\":\"$VIP_TAG\",\"token\":\"$TOKEN_B\"}"
expect_err "B sem permissão não atribui tag" "Só o admin ou quem tem permissão"
act x deleteTag "{\"groupId\":\"$GID\",\"tagId\":\"$VIP_TAG\",\"token\":\"$TOKEN_B\"}"
expect_err "B sem permissão não apaga tag" "Só o admin ou quem tem permissão"
act x setTagPermission "{\"groupId\":\"$GID\",\"memberId\":\"$SID_B\",\"canEditTags\":true,\"token\":\"$TOKEN_B\"}"
expect_err "B não concede permissão a si mesmo" "Só o admin"
act x setTagPermission "{\"groupId\":\"$GID\",\"memberId\":\"$SID_B\",\"canEditTags\":true,\"token\":\"$TOKEN_C\"}"
expect_err "C (membro comum) não concede permissão" "Só o admin"
# A (admin) concede a permissão a B; o estado passa a mostrar canEditTags
act x setTagPermission "{\"groupId\":\"$GID\",\"memberId\":\"$SID_B\",\"canEditTags\":true,\"token\":\"$TOKEN_A\"}"
act x getState "{\"token\":\"$TOKEN_B\"}"
python3 -c "
import sys,json
g=[g for g in json.load(sys.stdin)['data']['groups'] if g['id']=='$GID'][0]
me=[m for m in g['members'] if m.get('isSelf')]
assert len(me)==1 and me[0].get('canEditTags') is True, g['members']
" <<<"$OUT" && ok "getState (B): canEditTags true após concessão" || bad "getState (B) canEditTags" "$OUT"
# B com permissão: cria tag e atribui a C — mas não mexe na tag Admin
act x createTag "{\"groupId\":\"$GID\",\"name\":\"Teste B\",\"color\":\"emerald\",\"token\":\"$TOKEN_B\"}"
TAGB=$(has "['data']['tagId']")
[ -n "$TAGB" ] && [ "$TAGB" != "None" ] && ok "B com permissão cria tag ($TAGB)" || bad "B com permissão criar tag" "$OUT"
act x toggleMemberTag "{\"groupId\":\"$GID\",\"memberId\":\"$MID_C\",\"tagId\":\"$TAGB\",\"token\":\"$TOKEN_B\"}"
act x getState "{\"token\":\"$TOKEN_A\"}"
python3 -c "
import sys,json
g=[g for g in json.load(sys.stdin)['data']['groups'] if g['id']=='$GID'][0]
c=[m for m in g['members'] if m['id']=='$MID_C'][0]
assert '$TAGB' in c['tagIds'], c
" <<<"$OUT" && ok "B com permissão atribui tag a C" || bad "B atribuir tag a C" "$OUT"
act x toggleMemberTag "{\"groupId\":\"$GID\",\"memberId\":\"$SID_B\",\"tagId\":\"$ADMIN_TAG\",\"token\":\"$TOKEN_B\"}"
expect_err "B com permissão não mexe na tag Admin" "Só o admin"
# B com permissão apaga a tag que criou
act x deleteTag "{\"groupId\":\"$GID\",\"tagId\":\"$TAGB\",\"token\":\"$TOKEN_B\"}"
act x getState "{\"token\":\"$TOKEN_A\"}"
python3 -c "
import sys,json
g=[g for g in json.load(sys.stdin)['data']['groups'] if g['id']=='$GID'][0]
assert all(t['id']!='$TAGB' for t in g['tags']), g['tags']
assert sorted(t['name'] for t in g['tags'])==['Admin','VIP'], g['tags']
" <<<"$OUT" && ok "B com permissão apaga tag (sobram Admin e VIP)" || bad "B apagar tag" "$OUT"
# A tag Admin não pode ser apagada nem pelo admin
act x deleteTag "{\"groupId\":\"$GID\",\"tagId\":\"$ADMIN_TAG\",\"token\":\"$TOKEN_A\"}"
expect_err "tag Admin não pode ser apagada" "não pode ser apagada"
# A revoga a permissão de B: B volta a não poder criar tag
act x setTagPermission "{\"groupId\":\"$GID\",\"memberId\":\"$SID_B\",\"canEditTags\":false,\"token\":\"$TOKEN_A\"}"
act x getState "{\"token\":\"$TOKEN_B\"}"
python3 -c "
import sys,json
g=[g for g in json.load(sys.stdin)['data']['groups'] if g['id']=='$GID'][0]
me=[m for m in g['members'] if m.get('isSelf')]
assert len(me)==1 and me[0].get('canEditTags') is False, g['members']
" <<<"$OUT" && ok "getState (B): canEditTags false após revogação" || bad "getState (B) revogação" "$OUT"
act x createTag "{\"groupId\":\"$GID\",\"name\":\"Depois da revogação\",\"color\":\"sky\",\"token\":\"$TOKEN_B\"}"
expect_err "B sem permissão (revogada) não cria tag" "Só o admin ou quem tem permissão"
# deleteGroup: sem token, sessão inválida e membro comum são rejeitados
act x deleteGroup "{\"groupId\":\"$GID\"}"
expect_err "deleteGroup sem token rejeitado" "token: Invalid input"
act x deleteGroup "{\"groupId\":\"$GID\",\"token\":\"sessao-invalida\"}"
expect_err "deleteGroup com sessão inválida rejeitado" "Sessão expirada"
act x deleteGroup "{\"groupId\":\"$GID\",\"token\":\"$TOKEN_C\"}"
expect_err "C (membro comum) não exclui o grupo" "Só o admin"
# A (admin) exclui o grupo: some do estado de todo mundo; convite morre
act x deleteGroup "{\"groupId\":\"$GID\",\"token\":\"$TOKEN_A\"}"
expect_eq "A (admin) exclui o grupo (só sobra o da API v1)" "['data']['state']['groups'].__len__()" "1"
act x getState "{\"token\":\"$TOKEN_A\"}"
expect_eq "A vê só o grupo da API v1 após excluir" "['data']['groups'][0]['name']" "Grupo via API v1"
act x getState "{\"token\":\"$TOKEN_B\"}"
expect_eq "B vê 0 grupos após a exclusão" "['data']['groups'].__len__()" "0"
act x resolveInvite "{\"code\":\"$CODE\"}"
expect_err "convite do grupo excluído morre" "Convite inválido"
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200,\"token\":\"$TOKEN_A\"}"
expect_err "sala do grupo excluído some" "Sala não encontrada"
# Cascata: nada do grupo pode sobrar no banco (salas, mensagens, membros,
# tags, atribuições, bots e interações de dev do grupo)
python3 - <<PYEOF
import sqlite3
c = sqlite3.connect("$DB")
checks = [
    ("rooms", "group_id", "$GID"),
    ("members", "group_id", "$GID"),
    ("tags", "group_id", "$GID"),
    ("member_tags", "group_id", "$GID"),
    ("bot_memberships", "group_id", "$GID"),
    ("dev_interactions", "group_id", "$GID"),
    ("messages", "room_id", "$RID"),
    ("room_tags", "room_id", "$RID"),
]
for t, col, val in checks:
    n = c.execute(f"select count(*) from {t} where {col}=?", (val,)).fetchone()[0]
    assert n == 0, (t, n)
print("cascata deleteGroup ok")
PYEOF
[ "$?" == "0" ] && ok "cascata deleteGroup: nada do grupo sobra no banco" || bad "cascata deleteGroup" ""

# 30. avatar: foto, GIF e avatares padrão (setAvatar)
# GIF animado é gratuito para todos desde a 1.0.2 — a conta de teste NÃO
# tem o power Animate (nunca comprado na bateria), e mesmo assim o GIF
# passa. "default:<id>" só aceita os ids empacotados no cliente.
PNG1="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
GIF1="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
act x setAvatar "{\"avatarUrl\":\"$PNG1\",\"token\":\"$TOKEN\"}"
expect_eq "setAvatar foto PNG" "['data']['state']['profile']['avatarUrl']" "$PNG1"
act x setAvatar "{\"avatarUrl\":\"$GIF1\",\"token\":\"$TOKEN\"}"
expect_eq "setAvatar GIF sem Animate (gratuito na 1.0.2)" "['data']['state']['profile']['avatarUrl']" "$GIF1"
act x setAvatar "{\"avatarUrl\":\"default:gamepad\",\"token\":\"$TOKEN\"}"
expect_eq "setAvatar avatar padrão gamepad" "['data']['state']['profile']['avatarUrl']" "default:gamepad"
act x setAvatar "{\"avatarUrl\":\"default:banana\",\"token\":\"$TOKEN\"}"
expect_err "setAvatar avatar padrão desconhecido rejeitado" "Avatar padrão desconhecido"
act x setAvatar "{\"avatarUrl\":\"data:text/plain;base64,aGk=\",\"token\":\"$TOKEN\"}"
expect_err "setAvatar não-imagem rejeitado" "Foto inválida"
BIG_AVATAR_LEN=450000
# O payload de 450 KB não cabe na linha de comando do curl (ARG_MAX) —
# vai por arquivo, como o servidor receberia de um cliente real.
python3 -c "import json; json.dump({'action':'setAvatar','args':{'avatarUrl':'data:image/png;base64,'+'A'*$BIG_AVATAR_LEN,'token':'$TOKEN'}}, open('/tmp/big-avatar.json','w'))"
OUT=$(curl -s -X POST "$BASE/actions" -H 'content-type: application/json' --data @/tmp/big-avatar.json)
expect_err "setAvatar gigante rejeitado" "450000"
rm -f /tmp/big-avatar.json
act x setAvatar "{\"avatarUrl\":\"\",\"token\":\"$TOKEN\"}"
expect_eq "setAvatar vazio limpa o avatar" "['data']['state']['profile']['avatarUrl']" "None"
act x updateNickStyle "{\"nickCode\":\"\",\"statusText\":\"\",\"pawnFx\":\"none\",\"avatarUrl\":\"$GIF1\",\"token\":\"$TOKEN\"}"
expect_eq "updateNickStyle com GIF sem Animate (porta antiga liberada)" "['data']['state']['profile']['avatarUrl']" "$GIF1"
act x setAvatar "{\"avatarUrl\":\"\",\"token\":\"$TOKEN\"}"
expect_eq "limpeza final do avatar" "['data']['state']['profile']['avatarUrl']" "None"

# 31. rejoin de voz limpo: voiceJoin apaga sinais velhos do peer (fix do
# "saí e voltei e ninguém me ouve" — oferta velha reprocessada com o
# cursor zerado corrompia o peer novo com SDP de sessão morta).
# Setup próprio: a §29 apagou o grupo original, então E cria um grupo novo
# e F entra pelo convite.
act x registerAccount '{"displayName":"Usuário Z","username":"usuario_z","email":"z@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_Z=$(has "['data']['token']")
[ -n "$TOKEN_Z" ] && [ "$TOKEN_Z" != "None" ] && ok "Z registrado (§31)" || bad "E registrado (§31)" "$OUT"
act x createGroup '{"name":"Grupo Voz Rejoin","icon":"🎙️","tier":"standard","token":"'$TOKEN_Z'"}'
GID_Z=$(has "['data']['groupId']"); CODE_Z=$(has "['data']['inviteCode']")
[ -n "$GID_Z" ] && ok "Z cria grupo (§31)" || bad "Z cria grupo (§31)" "$OUT"
act x registerAccount '{"displayName":"Usuário Y","username":"usuario_y","email":"y@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_Y=$(has "['data']['token']")
act x joinByInvite "{\"code\":\"$CODE_Z\",\"token\":\"$TOKEN_Y\"}"
expect_eq "Y entra no grupo (§31)" "['data']['groupId']" "$GID_Z"
act x getState "{\"token\":\"$TOKEN_Z\"}"
RID_Z=$(has "['data']['groups'][0]['rooms'][0]['id']")
[ -n "$RID_Z" ] && ok "sala do grupo (§31): $RID_Z" || bad "sala do grupo (§31)" "$OUT"
act x signalSend "{\"roomId\":\"$RID_Z\",\"fromPeer\":\"peer-y-test\",\"toPeer\":\"peer-z-test\",\"kind\":\"offer\",\"payload\":\"{\\\"type\\\":\\\"offer\\\",\\\"sdp\\\":\\\"v=0 velha\\\"}\",\"token\":\"$TOKEN_Y\"}"
expect_eq "signalSend velho guardado" "['data']['ok']" "True"
act x signalPoll "{\"roomId\":\"$RID_Z\",\"peerId\":\"peer-z-test\",\"sinceId\":0,\"token\":\"$TOKEN_Z\"}"
expect_eq "Z vê o sinal velho antes do join" "['data']['signals'].__len__()" "1"
act x voiceJoin "{\"roomId\":\"$RID_Z\",\"peerId\":\"peer-z-test\",\"displayName\":\"Usuário Z\",\"pawn\":\"👤\",\"token\":\"$TOKEN_Z\"}"
[ "$(has "['data']['participants'].__len__()")" -ge 1 ] && ok "Z entra na voz (rejoin)" || bad "Z entra na voz (rejoin)" "$OUT"
act x signalPoll "{\"roomId\":\"$RID_Z\",\"peerId\":\"peer-z-test\",\"sinceId\":0,\"token\":\"$TOKEN_Z\"}"
expect_eq "voiceJoin apagou o sinal velho de E" "['data']['signals'].__len__()" "0"
act x signalSend "{\"roomId\":\"$RID_Z\",\"fromPeer\":\"peer-y-test\",\"toPeer\":\"peer-z-test\",\"kind\":\"offer\",\"payload\":\"{\\\"type\\\":\\\"offer\\\",\\\"sdp\\\":\\\"v=0 nova\\\"}\",\"token\":\"$TOKEN_Y\"}"
act x signalPoll "{\"roomId\":\"$RID_Z\",\"peerId\":\"peer-z-test\",\"sinceId\":0,\"token\":\"$TOKEN_Z\"}"
expect_eq "sinal novo após o join continua chegando" "['data']['signals'].__len__()" "1"
act x voiceLeave "{\"roomId\":\"$RID_Z\",\"peerId\":\"peer-z-test\",\"token\":\"$TOKEN_Z\"}"
expect_eq "Z sai da voz (limpeza)" "['data']['ok']" "True"

# 32. Coins pausados: todo gasto com Coins rejeitado no servidor
# (O grupo da §6 foi excluído na §29: cria um grupo novo aqui para o
# teste do upgrade — ele também serve de sala para a §33.)
act x createGroup '{"name":"Grupo Pausa Teste","icon":"⏸️","tier":"standard","token":"'$TOKEN'"}'
GID32=$(has "['data']['groupId']"); CODE32=$(has "['data']['inviteCode']")
[ -n "$GID32" ] && ok "grupo §32 criado" || bad "grupo §32" "$OUT"
act x getState '{"token":"'$TOKEN'"}'
RID32=$(python3 -c "import sys,json; d=json.load(sys.stdin); print([r['id'] for g in d['data']['groups'] if g['id']=='$GID32' for r in g['rooms']][0])" <<<"$OUT" 2>/dev/null)
[ -n "$RID32" ] && ok "sala §32: $RID32" || bad "sala §32" "$OUT"
act x buyAllPowers '{"token":"'$TOKEN'"}'
expect_err "buyAllPowers com Coins pausados rejeitado" "Coins em breve"
act x createGroup '{"name":"Grupo Supremo Teste","icon":"👑","tier":"supreme","token":"'$TOKEN'"}'
expect_err "criar Grupo Supremo com Coins pausados rejeitado" "Coins em breve"
act x upgradeSupreme "{\"groupId\":\"$GID32\",\"token\":\"$TOKEN\"}"
expect_err "upgrade para Supremo com Coins pausados rejeitado" "Coins em breve"
act x getState '{"token":"'$TOKEN'"}'
expect_eq "nada foi gasto com a pausa" "['data']['profile']['coins']" "2000"

# 33. Powers liberados para os 100 primeiros (por ordem de criação)
# Conta nº 1 (filler01) e nº 100 (filler100) têm o grant; a conta nº 101
# (usuário de teste principal) não tem. O grant vale no chat, no nick e
# em equipar — sem comprar nada.
act x getState "{\"token\":\"$TOKEN_F1\"}"
expect_eq "conta nº 1 tem powersFree" "['data']['powersFree']" "True"
expect_eq "conta nº 1 tem os 171 powers" "['data']['ownedMagics'].__len__()" "171"
act x getState "{\"token\":\"$TOKEN_F100\"}"
expect_eq "conta nº 100 tem powersFree" "['data']['powersFree']" "True"
act x getState '{"token":"'$TOKEN'"}'
expect_eq "conta nº 101 NÃO tem powersFree" "['data']['powersFree']" "False"
expect_eq "conta nº 101 não tem powers" "['data']['ownedMagics'].__len__()" "0"
# A conta nº 1 entra no grupo pelo convite e usa power no chat sem comprar.
act x joinByInvite "{\"code\":\"$CODE32\",\"token\":\"$TOKEN_F1\"}"
expect_eq "conta nº 1 entra no grupo" "['data']['groupId']" "$GID32"
# O selo do perfil: a flag powersFree viaja na linha de cada membro, então
# o card de qualquer pessoa mostra o selo quando ela tem o grant.
UID_F1=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='filler1'\").fetchone()[0])")
act x getState '{"token":"'$TOKEN'"}'
python3 -c "
import sys,json
gs=json.load(sys.stdin)['data']['groups']
g=[x for x in gs if x['id']=='$GID32'][0]
ms=g['members']
f1=[m for m in ms if m['userId']=='$UID_F1'][0]
assert f1['powersFree'] is True, f1
me=[m for m in ms if m['isSelf']][0]
assert me['powersFree'] is False, me
" <<<"$OUT" && ok "membro: nº 1 com powersFree, nº 101 sem" || bad "membro powersFree" "$OUT"
act x getState "{\"token\":\"$TOKEN_F1\"}"
python3 -c "
import sys,json
gs=json.load(sys.stdin)['data']['groups']
g=[x for x in gs if x['id']=='$GID32'][0]
me=[m for m in g['members'] if m['isSelf']][0]
assert me['powersFree'] is True, me
" <<<"$OUT" && ok "nº 1 vê o próprio powersFree no membro" || bad "nº 1 powersFree no membro" "$OUT"
act x sendMessage "{\"groupId\":\"$GID32\",\"roomId\":\"$RID32\",\"text\":\"(six#hat)\",\"token\":\"$TOKEN_F1\"}"
expect_eq "conta nº 1 usa (six#hat) sem comprar" "['data']['message']['usedPowers'].__contains__('hat')" "True"
act x equipMagic '{"magicId":"neon","token":"'$TOKEN_F1'"}'
expect_eq "conta nº 1 equipa neon sem comprar" "['data']['state']['profile']['equippedMagic']" "neon"
act x updateNickStyle '{"nickCode":"(glow#FFFFFF)","statusText":"","pawnFx":"none","avatarUrl":"","token":"'$TOKEN_F1'"}'
expect_eq "conta nº 1 salva nick com glow sem comprar" "['data']['state']['profile']['nickCode']" "(glow#FFFFFF)"
# A conta nº 101 continua sem: equipar e nick com power são rejeitados.
act x equipMagic '{"magicId":"neon","token":"'$TOKEN'"}'
expect_err "conta nº 101 não equipa power que não tem" "não possui este Power"
act x sendMessage "{\"groupId\":\"$GID32\",\"roomId\":\"$RID32\",\"text\":\"(six#hat)\",\"token\":\"$TOKEN\"}"
expect_eq "conta nº 101: (six#hat) fica sem power" "['data']['message']['usedPowers']" "[]"

# 34. Adicionar amigo pelo perfil/lista (por id da conta)
# usuario_c pede a usuario_d: sem pedido anterior entre eles (§20 só
# ligou o usuário de teste a usuario_b).
UID_C=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_c'\").fetchone()[0])")
UID_D=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_d'\").fetchone()[0])")
act x sendFriendRequestByUserId "{\"token\":\"$TOKEN_C\",\"userId\":\"$UID_D\"}"
expect_eq "pedido pelo perfil (por id) ok" "['data']['ok']" "True"
expect_eq "pedido pelo perfil: para o nome certo" "['data']['toDisplayName']" "Quarto Usuário"
act x sendFriendRequestByUserId "{\"token\":\"$TOKEN_C\",\"userId\":\"$UID_D\"}"
expect_err "pedido duplicado (por id) rejeitado" "Já existe um pedido"
act x sendFriendRequestByUserId "{\"token\":\"$TOKEN_C\",\"userId\":\"$UID_C\"}"
expect_err "adicionar a si mesmo (por id) rejeitado" "si mesmo"
act x sendFriendRequestByUserId '{"token":"'$TOKEN_C'","userId":"usr-inexistente"}'
expect_err "usuário inexistente (por id) rejeitado" "não encontrado"
act x listFriendRequests "{\"token\":\"$TOKEN_D\"}"
expect_eq "pedido visível nos Pedidos do destinatário" "['data']['incoming'].__len__()" "1"
expect_eq "pedido veio do usuário certo" "['data']['incoming'][0]['fromDisplayName']" "Terceiro Usuário"
act x listFriendRequests "{\"token\":\"$TOKEN_C\"}"
expect_eq "pedido visível nos enviados de quem pediu" "['data']['outgoing'].__len__()" "1"

# 35. LGPD: idade mínima (18+), consentimento, exportação e exclusão
# (migração 0017 + server/src/lgpd.ts + actions exportMyData,
# deleteMyAccount, confirmLgpdConsent + GET /privacidade e /termos).
# A 0017 já tem os marcadores `--> statement-breakpoint` — num banco
# limpo as 4 colunas têm de existir; se faltar alguma, a migração não
# foi aplicada e nada desta seção é confiável (o teste falha aqui).
DOB_ADULTO=631152000000  # 1990-01-01, 36 anos
DOB_MENOR=$(python3 -c "import time; print(int((time.time() - 15*365.25*24*3600) * 1000))")  # 15 anos
python3 - <<PYEOF
import sqlite3, sys
cols = {r[1] for r in sqlite3.connect("$DB").execute("pragma table_info(users)")}
missing = {"date_of_birth", "consent_privacy_at", "consent_terms_at", "consent_version"} - cols
if missing:
    print("FAIL: faltam colunas LGPD em users:", sorted(missing)); sys.exit(1)
print("migração 0017 aplicada — 4 colunas LGPD em users")
PYEOF
[ "$?" == "0" ] && ok "migração 0017: 4 colunas LGPD existem" || bad "migração 0017" "coluna LGPD ausente em users"
# (a) menor de 18 rejeitado
act x registerAccount "{\"displayName\":\"Menor Teste\",\"username\":\"lgpd_menor\",\"email\":\"menor@teste.com\",\"password\":\"senha123\",\"dateOfBirth\":$DOB_MENOR,\"acceptedPrivacy\":true,\"acceptedTerms\":true}"
expect_err "cadastro menor de 18 rejeitado" "18 anos ou mais"
# (b) sem aceite rejeitado — nenhum aceite, e só um dos dois
act x registerAccount "{\"displayName\":\"Sem Aceite\",\"username\":\"lgpd_semaceite\",\"email\":\"semaceite@teste.com\",\"password\":\"senha123\",\"dateOfBirth\":$DOB_ADULTO}"
expect_err "cadastro sem aceite rejeitado" "aceitar a Política de Privacidade"
act x registerAccount "{\"displayName\":\"Só Um Aceite\",\"username\":\"lgpd_umaceite\",\"email\":\"umaceite@teste.com\",\"password\":\"senha123\",\"dateOfBirth\":$DOB_ADULTO,\"acceptedPrivacy\":true,\"acceptedTerms\":false}"
expect_err "cadastro com só um aceite rejeitado" "aceitar a Política de Privacidade"
# (c) sem data de nascimento rejeitado (com os dois aceites)
act x registerAccount '{"displayName":"Sem DOB","username":"lgpd_semdob","email":"semdob@teste.com","password":"senha123","acceptedPrivacy":true,"acceptedTerms":true}'
expect_err "cadastro sem data de nascimento rejeitado" "Informe sua data de nascimento"
# Nenhum dos cadastros rejeitados acima criou conta.
python3 - <<PYEOF
import sqlite3, sys
c = sqlite3.connect("$DB")
n = c.execute("select count(*) from users where username in ('lgpd_menor','lgpd_semaceite','lgpd_umaceite','lgpd_semdob')").fetchone()[0]
sys.exit(0 if n == 0 else 1)
PYEOF
[ "$?" == "0" ] && ok "cadastros LGPD rejeitados não criaram conta" || bad "cadastro rejeitado criou conta" ""
# (d) cadastro válido registra o consentimento com versão "1.0"
act x registerAccount '{"displayName":"LGPD Válido","username":"lgpd_valido","email":"valido-lgpd@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_LGPD=$(has "['data']['token']")
[ -n "$TOKEN_LGPD" ] && [ "$TOKEN_LGPD" != "None" ] && ok "cadastro válido com consentimento cria conta + token" || bad "cadastro LGPD válido" "$OUT"
act x getState "{\"token\":\"$TOKEN_LGPD\"}"
expect_eq "cadastro válido: needsLgpdConsent false" "['data']['needsLgpdConsent']" "False"
expect_eq "cadastro válido: policyVersion 1.0" "['data']['lgpd']['policyVersion']" "1.0"
expect_eq "cadastro válido: DPO" "['data']['lgpd']['dpoName']" "Allef Oliveira"
expect_eq "cadastro válido: e-mail do DPO" "['data']['lgpd']['dpoEmail']" "allef.oliveira.silva@gmail.com"
expect_eq "cadastro válido: consent version 1.0" "['data']['lgpd']['consent']['version']" "1.0"
expect_eq "cadastro válido: privacyAt registrado" "['data']['lgpd']['consent']['privacyAt'] is not None" "True"
expect_eq "cadastro válido: termsAt registrado" "['data']['lgpd']['consent']['termsAt'] is not None" "True"
python3 - <<PYEOF
import sqlite3, sys
c = sqlite3.connect("$DB")
row = c.execute("select date_of_birth, consent_version, consent_privacy_at, consent_terms_at from users where username='lgpd_valido'").fetchone()
sys.exit(0 if row and row[0] == 631152000000 and row[1] == "1.0" and row[2] and row[3] else 1)
PYEOF
[ "$?" == "0" ] && ok "cadastro válido: DOB + consent_version 1.0 gravados no banco" || bad "consentimento no banco" ""
# (e) conta legada: sem DOB/consentimento no banco, o gate acende e o
# confirmLgpdConsent desbloqueia (menor e sem aceite continuam barrados).
act x registerAccount '{"displayName":"Conta Legada","username":"lgpd_legado","email":"legado-lgpd@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_LEG=$(has "['data']['token']")
[ -n "$TOKEN_LEG" ] && [ "$TOKEN_LEG" != "None" ] && ok "conta legada criada (antes de zerar os campos)" || bad "conta legada" "$OUT"
python3 - <<PYEOF
import sqlite3
c = sqlite3.connect("$DB")
c.execute("update users set date_of_birth=NULL, consent_privacy_at=NULL, consent_terms_at=NULL, consent_version=NULL where username='lgpd_legado'")
c.commit()
PYEOF
act x getState "{\"token\":\"$TOKEN_LEG\"}"
expect_eq "conta legada: needsLgpdConsent true" "['data']['needsLgpdConsent']" "True"
expect_eq "conta legada: consent null" "['data']['lgpd']['consent']" "None"
expect_eq "conta legada: policyVersion continua 1.0" "['data']['lgpd']['policyVersion']" "1.0"
act x confirmLgpdConsent "{\"token\":\"$TOKEN_LEG\",\"dateOfBirth\":$DOB_MENOR,\"acceptedPrivacy\":true,\"acceptedTerms\":true}"
expect_err "legada: confirm de menor rejeitado" "18 anos ou mais"
act x confirmLgpdConsent "{\"token\":\"$TOKEN_LEG\",\"dateOfBirth\":$DOB_ADULTO,\"acceptedPrivacy\":true,\"acceptedTerms\":false}"
expect_err "legada: confirm sem aceite rejeitado" "aceitar a Política de Privacidade"
act x confirmLgpdConsent "{\"token\":\"$TOKEN_LEG\",\"dateOfBirth\":$DOB_ADULTO,\"acceptedPrivacy\":true,\"acceptedTerms\":true}"
expect_eq "legada: confirm válido desbloqueia" "['data']['ok']" "True"
expect_eq "legada: state sem gate após confirm" "['data']['state']['needsLgpdConsent']" "False"
expect_eq "legada: consent version 1.0 após confirm" "['data']['state']['lgpd']['consent']['version']" "1.0"
act x getState "{\"token\":\"$TOKEN_LEG\"}"
expect_eq "legada: getState confirma o desbloqueio" "['data']['needsLgpdConsent']" "False"
# (f) exportMyData só devolve dados do próprio usuário: A e B no mesmo
# grupo, cada um com a sua mensagem; o export de A não pode conter o
# texto da mensagem de B nem o e-mail de B (e vice-versa).
act x registerAccount '{"displayName":"Export A","username":"lgpd_a","email":"a-lgpd@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_EA=$(has "['data']['token']")
[ -n "$TOKEN_EA" ] && [ "$TOKEN_EA" != "None" ] && ok "usuário A do export registrado" || bad "usuário A do export" "$OUT"
act x registerAccount '{"displayName":"Export B","username":"lgpd_b","email":"b-lgpd@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_EB=$(has "['data']['token']")
[ -n "$TOKEN_EB" ] && [ "$TOKEN_EB" != "None" ] && ok "usuário B do export registrado" || bad "usuário B do export" "$OUT"
act x createGroup '{"name":"Grupo Export LGPD","icon":"🔒","tier":"standard","token":"'$TOKEN_EA'"}'
GID_LG=$(has "['data']['groupId']"); CODE_LG=$(has "['data']['inviteCode']")
[ -n "$GID_LG" ] && ok "grupo do export criado" || bad "grupo do export" "$OUT"
act x joinByInvite "{\"code\":\"$CODE_LG\",\"token\":\"$TOKEN_EB\"}"
expect_eq "B entra no grupo do export" "['data']['groupId']" "$GID_LG"
act x getState "{\"token\":\"$TOKEN_EA\"}"
RID_LG=$(python3 -c "import sys,json; d=json.load(sys.stdin); print([r['id'] for g in d['data']['groups'] if g['id']=='$GID_LG' for r in g['rooms']][0])" <<<"$OUT" 2>/dev/null)
[ -n "$RID_LG" ] && ok "sala do export: $RID_LG" || bad "sala do export" "$OUT"
act x sendMessage "{\"groupId\":\"$GID_LG\",\"roomId\":\"$RID_LG\",\"text\":\"SEGREDO_GRUPO_A_UNICO_7f3a\",\"token\":\"$TOKEN_EA\"}"
[ -n "$(has "['data']['message']['id']")" ] && [ "$(has "['data']['message']['id']")" != "None" ] && ok "A envia mensagem no grupo do export" || bad "mensagem de A" "$OUT"
act x sendMessage "{\"groupId\":\"$GID_LG\",\"roomId\":\"$RID_LG\",\"text\":\"SEGREDO_GRUPO_B_UNICO_9c1e\",\"token\":\"$TOKEN_EB\"}"
[ -n "$(has "['data']['message']['id']")" ] && [ "$(has "['data']['message']['id']")" != "None" ] && ok "B envia mensagem no grupo do export" || bad "mensagem de B" "$OUT"
act x exportMyData "{\"token\":\"$TOKEN_EA\"}"
expect_eq "export de A: policyVersion 1.0" "['data']['policyVersion']" "1.0"
expect_eq "export de A: e-mail próprio" "['data']['account']['email']" "a-lgpd@teste.com"
expect_eq "export de A: consent version 1.0" "['data']['consent']['version']" "1.0"
expect_eq "export de A: dados compartilhados sinalizados" "['data']['sharedData']['fields'].__contains__('powers')" "True"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
raw=json.dumps(d)
assert 'SEGREDO_GRUPO_A_UNICO_7f3a' in raw, 'falta a própria mensagem no export'
assert 'SEGREDO_GRUPO_B_UNICO_9c1e' not in raw, 'export vazou a mensagem de B'
assert 'b-lgpd@teste.com' not in raw, 'export vazou o e-mail de B'
assert any(m['text']=='SEGREDO_GRUPO_A_UNICO_7f3a' for m in d['groupMessages']), d['groupMessages']
" <<<"$OUT" && ok "export de A: só dados de A (sem texto nem e-mail de B)" || bad "export de A vazou dados de B" "$OUT"
act x exportMyData "{\"token\":\"$TOKEN_EB\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
raw=json.dumps(d)
assert 'SEGREDO_GRUPO_B_UNICO_9c1e' in raw, 'falta a própria mensagem no export'
assert 'SEGREDO_GRUPO_A_UNICO_7f3a' not in raw, 'export vazou a mensagem de A'
assert 'a-lgpd@teste.com' not in raw, 'export vazou o e-mail de A'
" <<<"$OUT" && ok "export de B: só dados de B (sem texto nem e-mail de A)" || bad "export de B vazou dados de A" "$OUT"
act x exportMyData '{"token":"sessao-invalida"}'
expect_err "export sem sessão rejeitado" "Sessão expirada"
# (g) deleteMyAccount: sem confirm não apaga; com confirm apaga a conta,
# anonimiza a mensagem em grupo e mantém o grupo (e a mensagem de A).
act x deleteMyAccount "{\"token\":\"$TOKEN_EB\",\"confirm\":false}"
expect_err "excluir sem confirm rejeitado" "Confirme a exclusão"
act x loginAccount '{"identifier":"lgpd_b","password":"senha123"}'
[ -n "$(has "['data']['token']")" ] && [ "$(has "['data']['token']")" != "None" ] && ok "B ainda loga após a tentativa sem confirm" || bad "B deveria continuar existindo" "$OUT"
act x deleteMyAccount "{\"token\":\"$TOKEN_EB\",\"confirm\":true}"
expect_eq "excluir com confirm ok" "['data']['ok']" "True"
act x loginAccount '{"identifier":"lgpd_b","password":"senha123"}'
expect_err "login após exclusão recusa a conta" "Conta não encontrada"
act x getState "{\"token\":\"$TOKEN_EB\"}"
expect_eq "token morto após exclusão: 0 grupos" "['data']['groups'].__len__()" "0"
python3 - <<PYEOF
import sqlite3, sys
c = sqlite3.connect("$DB")
assert c.execute("select count(*) from users where username='lgpd_b'").fetchone()[0] == 0, "usuário B ainda existe"
row = c.execute("select sender_id, sender_name from messages where text='SEGREDO_GRUPO_B_UNICO_9c1e'").fetchone()
assert row == ("deleted", "Usuário excluído"), row
assert c.execute("select count(*) from groups where id=?", ("$GID_LG",)).fetchone()[0] == 1, "grupo sumiu"
rowA = c.execute("select sender_name from messages where text='SEGREDO_GRUPO_A_UNICO_7f3a'").fetchone()
assert rowA and rowA[0].startswith("Export A") and rowA[0] != "Usuário excluído", rowA
assert c.execute("select count(*) from sessions where user_id not in (select id from users)").fetchone()[0] == 0, "sessão órfã"
PYEOF
[ "$?" == "0" ] && ok "exclusão: conta some, msg de B anonimizada, msg de A intacta, grupo mantido" || bad "exclusão no banco" ""
# (h) GET /privacidade e /termos servem o documento real (os dois .md
# existem em docs/ — o teste confirma o conteúdo do .md, não o
# fallback: "não vende dados" só existe na política e "Limitação de
# responsabilidade" só existe nos termos).
CODE_HTTP=$(curl -s -o /tmp/finfo-priv.html -w "%{http_code}" "$BASE/privacidade")
[ "$CODE_HTTP" == "200" ] && ok "GET /privacidade = 200" || bad "GET /privacidade" "HTTP $CODE_HTTP"
grep -q "Allef Oliveira" /tmp/finfo-priv.html && grep -q "18 anos" /tmp/finfo-priv.html && ok "GET /privacidade: DPO + 18 anos no texto" || bad "GET /privacidade conteúdo" "$(head -c 200 /tmp/finfo-priv.html)"
grep -q "não vende dados" /tmp/finfo-priv.html && ok "GET /privacidade: conteúdo do .md (não o fallback)" || bad "GET /privacidade .md" "$(head -c 200 /tmp/finfo-priv.html)"
[ "$(wc -c < /tmp/finfo-priv.html)" -gt 1000 ] && ok "GET /privacidade: conteúdo real (não em branco)" || bad "GET /privacidade tamanho" ""
CODE_HTTP=$(curl -s -o /tmp/finfo-termos.html -w "%{http_code}" "$BASE/termos")
[ "$CODE_HTTP" == "200" ] && ok "GET /termos = 200" || bad "GET /termos" "HTTP $CODE_HTTP"
grep -q "18 anos" /tmp/finfo-termos.html && grep -q "Allef Oliveira" /tmp/finfo-termos.html && ok "GET /termos: 18 anos + DPO no texto" || bad "GET /termos conteúdo" "$(head -c 200 /tmp/finfo-termos.html)"
grep -q "Limitação de responsabilidade" /tmp/finfo-termos.html && ok "GET /termos: conteúdo do .md (não o fallback)" || bad "GET /termos .md" "$(head -c 200 /tmp/finfo-termos.html)"
[ "$(wc -c < /tmp/finfo-termos.html)" -gt 1000 ] && ok "GET /termos: conteúdo real (não em branco)" || bad "GET /termos tamanho" ""

# 36. Menus de contexto estilo Discord (1.0.6): categorias, eventos,
# pastas, notas/apelidos, bloqueio, perfil por servidor, silêncio e
# leitura, mover na voz, chamada 1:1, pedido de transmissão, denúncias,
# sair/transferir admin, código de verificação e exportação/exclusão.
# Setup próprio: E36 cria o grupo (admin), F36 entra pelo convite.
act x registerAccount '{"displayName":"Usuário E36","username":"usuario_e36","email":"e36@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_E36=$(has "['data']['token']")
[ -n "$TOKEN_E36" ] && [ "$TOKEN_E36" != "None" ] && ok "E36 registrado (§36)" || bad "E36 registrado (§36)" "$OUT"
act x registerAccount '{"displayName":"Usuário F36","username":"usuario_f36","email":"f36@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_F36=$(has "['data']['token']")
[ -n "$TOKEN_F36" ] && [ "$TOKEN_F36" != "None" ] && ok "F36 registrado (§36)" || bad "F36 registrado (§36)" "$OUT"
UID_E36=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_e36'\").fetchone()[0])")
UID_F36=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_f36'\").fetchone()[0])")
act x createGroup '{"name":"Grupo 36","icon":"🧪","tier":"standard","token":"'$TOKEN_E36'"}'
GID36=$(has "['data']['groupId']"); CODE36=$(has "['data']['inviteCode']")
[ -n "$GID36" ] && ok "grupo §36 criado" || bad "grupo §36" "$OUT"
act x joinByInvite "{\"code\":\"$CODE36\",\"token\":\"$TOKEN_F36\"}"
expect_eq "F36 entra no grupo (§36)" "['data']['groupId']" "$GID36"
act x getState "{\"token\":\"$TOKEN_E36\"}"
RID36=$(python3 -c "import sys,json; d=json.load(sys.stdin); print([r['id'] for g in d['data']['groups'] if g['id']=='$GID36' for r in g['rooms']][0])" <<<"$OUT" 2>/dev/null)
MID_E36=$(python3 -c "import sys,json; d=json.load(sys.stdin); print([m['id'] for g in d['data']['groups'] if g['id']=='$GID36' for m in g['members'] if m['isSelf']][0])" <<<"$OUT" 2>/dev/null)
MID_F36=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from members where group_id='$GID36' and user_id='$UID_F36'\").fetchone()[0])")
[ -n "$RID36" ] && [ -n "$MID_E36" ] && [ -n "$MID_F36" ] && ok "ids §36: sala/membros" || bad "ids §36" "$OUT"
# Migração 0019: todas as tabelas novas existem, com as colunas novas.
python3 - <<PYEOF
import sqlite3
c = sqlite3.connect("$DB")
tables = {r[0] for r in c.execute("select name from sqlite_master where type='table'")}
for t in ["room_categories","group_events","event_rsvps","group_folders","group_folder_items","user_notes","friend_nicknames","user_blocks","member_profiles","user_group_settings","user_room_settings","user_room_read","server_reports","calls","notifications"]:
    assert t in tables, t
assert "category_id" in [r[1] for r in c.execute("pragma table_info(rooms)")], "rooms.category_id"
assert "user_id" in [r[1] for r in c.execute("pragma table_info(voice_participants)")], "voice_participants.user_id"
print("migração 0019 ok")
PYEOF
[ "$?" == "0" ] && ok "migração 0019: tabelas + colunas no banco" || bad "migração 0019" ""
# Código de verificação: formato 4x4 dígitos, determinístico, igual no
# membro visto pelo outro usuário.
act x getState "{\"token\":\"$TOKEN_E36\"}"
CODE_E36=$(has "['data']['myVerificationCode']")
python3 -c "
import re
assert re.fullmatch(r'[0-9]{4} [0-9]{4} [0-9]{4} [0-9]{4}', '''$CODE_E36'''), '''$CODE_E36'''
" && ok "código de verificação: formato 4x4 dígitos" || bad "código de verificação formato" "$CODE_E36"
act x getState "{\"token\":\"$TOKEN_E36\"}"
[ "$(has "['data']['myVerificationCode']")" == "$CODE_E36" ] && ok "código de verificação determinístico" || bad "código de verificação determinístico" "$OUT"
act x getState "{\"token\":\"$TOKEN_F36\"}"
CODE_F36=$(has "['data']['myVerificationCode']")
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
f=[m for m in g['members'] if m['userId']=='$UID_F36'][0]
assert f['verificationCode']=='$CODE_F36', f
" <<<"$OUT" && ok "memberShape.verificationCode de F36 visto por E36" || bad "verificationCode no membro" "$OUT"
# Categorias de salas: criar/renomear/mover sala/apagar; não-admin rejeitado.
act x createCategory "{\"groupId\":\"$GID36\",\"name\":\"Geral\",\"token\":\"$TOKEN_F36\"}"
expect_err "F36 (membro comum) não cria categoria" "Só o admin ou quem tem permissão"
act x createCategory "{\"groupId\":\"$GID36\",\"name\":\"Geral\",\"token\":\"$TOKEN_E36\"}"
CAT36=$(has "['data']['categoryId']")
[ -n "$CAT36" ] && [ "$CAT36" != "None" ] && ok "E36 cria categoria ($CAT36)" || bad "criar categoria" "$OUT"
act x renameCategory "{\"groupId\":\"$GID36\",\"categoryId\":\"$CAT36\",\"name\":\"Principal\",\"token\":\"$TOKEN_E36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
assert [c['name'] for c in g['categories']]==['Principal'], g['categories']
" <<<"$OUT" && ok "categoria renomeada" || bad "renomear categoria" "$OUT"
act x setRoomCategory "{\"groupId\":\"$GID36\",\"roomId\":\"$RID36\",\"categoryId\":\"$CAT36\",\"token\":\"$TOKEN_F36\"}"
expect_err "F36 não move sala para categoria" "Só o admin ou quem tem permissão"
act x setRoomCategory "{\"groupId\":\"$GID36\",\"roomId\":\"$RID36\",\"categoryId\":\"$CAT36\",\"token\":\"$TOKEN_E36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
r=[x for x in g['rooms'] if x['id']=='$RID36'][0]
assert r['categoryId']=='$CAT36', r
" <<<"$OUT" && ok "sala movida para a categoria" || bad "mover sala para categoria" "$OUT"
act x setRoomCategory "{\"groupId\":\"$GID36\",\"roomId\":\"$RID36\",\"categoryId\":\"cat-inexistente\",\"token\":\"$TOKEN_E36\"}"
expect_err "categoria inexistente rejeitada" "não encontrada"
act x deleteCategory "{\"groupId\":\"$GID36\",\"categoryId\":\"$CAT36\",\"token\":\"$TOKEN_E36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
r=[x for x in g['rooms'] if x['id']=='$RID36'][0]
assert g['categories']==[] and r['categoryId'] is None, (g['categories'], r)
" <<<"$OUT" && ok "apagar categoria: sala fica sem categoria" || bad "apagar categoria" "$OUT"
# Salas: criar/renomear/apagar só admin ou com permissão de tags.
act x saveRoom "{\"groupId\":\"$GID36\",\"roomId\":null,\"name\":\"Sala Extra\",\"restricted\":false,\"allowedTagIds\":[],\"token\":\"$TOKEN_F36\"}"
expect_err "F36 não cria sala" "Só o admin ou quem tem permissão"
act x saveRoom "{\"groupId\":\"$GID36\",\"roomId\":null,\"name\":\"Sala Extra\",\"restricted\":false,\"allowedTagIds\":[],\"token\":\"$TOKEN_E36\"}"
RID36B=$(has "['data']['roomId']")
[ -n "$RID36B" ] && [ "$RID36B" != "None" ] && ok "E36 cria sala extra ($RID36B)" || bad "criar sala extra" "$OUT"
act x deleteRoom "{\"groupId\":\"$GID36\",\"roomId\":\"$RID36B\",\"token\":\"$TOKEN_F36\"}"
expect_err "F36 não apaga sala" "Só o admin ou quem tem permissão"
act x saveRoom "{\"groupId\":\"$GID36\",\"roomId\":\"$RID36B\",\"name\":\"Sala Extra 2\",\"restricted\":false,\"allowedTagIds\":[],\"token\":\"$TOKEN_F36\"}"
expect_err "F36 não renomeia sala" "Só o admin ou quem tem permissão"
# Eventos: criar (membro pode), RSVP, apagar (criador e admin).
FUTURE=$(( $(date +%s)*1000 + 3600000 )); PAST=$(( $(date +%s)*1000 - 60000 ))
act x createEvent "{\"groupId\":\"$GID36\",\"name\":\"Evento passado\",\"startsAt\":$PAST,\"token\":\"$TOKEN_F36\"}"
expect_err "evento no passado rejeitado" "futuro"
act x createEvent "{\"groupId\":\"$GID36\",\"roomId\":\"$RID36\",\"name\":\"Noite de jogos\",\"description\":\"Vamos jogar\",\"startsAt\":$FUTURE,\"token\":\"$TOKEN_F36\"}"
EVT36=$(has "['data']['eventId']")
[ -n "$EVT36" ] && [ "$EVT36" != "None" ] && ok "F36 cria evento ($EVT36)" || bad "criar evento" "$OUT"
act x getState "{\"token\":\"$TOKEN_F36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
e=[x for x in g['events'] if x['id']=='$EVT36'][0]
assert e['name']=='Noite de jogos' and e['roomId']=='$RID36', e
assert e['createdByName']=='Usuário F36' and e['myRsvp']=='none' and e['rsvpCount']==0, e
" <<<"$OUT" && ok "evento aparece no estado" || bad "evento no estado" "$OUT"
act x rsvpEvent "{\"eventId\":\"$EVT36\",\"status\":\"going\",\"token\":\"$TOKEN_F36\"}"
expect_eq "RSVP going ok" "['data']['ok']" "True"
act x rsvpEvent "{\"eventId\":\"$EVT36\",\"status\":\"interested\",\"token\":\"$TOKEN_E36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
e=[x for x in g['events'] if x['id']=='$EVT36'][0]
assert e['rsvpCount']==2 and e['myRsvp']=='interested', e
" <<<"$OUT" && ok "RSVP: 2 confirmados, meu é interested" || bad "RSVP contagem" "$OUT"
act x rsvpEvent "{\"eventId\":\"$EVT36\",\"status\":\"none\",\"token\":\"$TOKEN_F36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
e=[x for x in g['events'] if x['id']=='$EVT36'][0]
assert e['rsvpCount']==1, e
" <<<"$OUT" && ok "RSVP none remove (volta a 1)" || bad "RSVP none" "$OUT"
act x deleteEvent "{\"groupId\":\"$GID36\",\"eventId\":\"$EVT36\",\"token\":\"$TOKEN_E36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
expect_eq "admin apaga evento do membro" "['data']['groups'][0]['events'].__len__()" "0"
act x createEvent "{\"groupId\":\"$GID36\",\"name\":\"Evento do admin\",\"startsAt\":$FUTURE,\"token\":\"$TOKEN_E36\"}"
EVT36B=$(has "['data']['eventId']")
act x deleteEvent "{\"groupId\":\"$GID36\",\"eventId\":\"$EVT36B\",\"token\":\"$TOKEN_F36\"}"
expect_err "F36 não apaga evento do admin" "Só quem criou"
act x deleteEvent "{\"groupId\":\"$GID36\",\"eventId\":\"$EVT36B\",\"token\":\"$TOKEN_E36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
expect_eq "criador apaga o próprio evento" "['data']['groups'][0]['events'].__len__()" "0"
# Pastas de grupos: criar/mover/remover/renomear/apagar; pasta alheia rejeitada.
act x createGroupFolder "{\"name\":\"Jogos\",\"token\":\"$TOKEN_E36\"}"
FLD36=$(has "['data']['folderId']")
[ -n "$FLD36" ] && [ "$FLD36" != "None" ] && ok "E36 cria pasta ($FLD36)" || bad "criar pasta" "$OUT"
act x moveGroupToFolder "{\"groupId\":\"$GID36\",\"folderId\":\"$FLD36\",\"token\":\"$TOKEN_E36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
fs=json.load(sys.stdin)['data']['folders']
assert len(fs)==1 and fs[0]['groupIds']==['$GID36'], fs
" <<<"$OUT" && ok "grupo na pasta (estado)" || bad "mover grupo para pasta" "$OUT"
act x moveGroupToFolder "{\"groupId\":\"$GID36\",\"folderId\":\"$FLD36\",\"token\":\"$TOKEN_F36\"}"
expect_err "F36 não move grupo para pasta de E36" "Pasta não encontrada"
act x moveGroupToFolder "{\"groupId\":\"$GID36\",\"folderId\":null,\"token\":\"$TOKEN_E36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
fs=json.load(sys.stdin)['data']['folders']
assert len(fs)==1 and fs[0]['groupIds']==[], fs
" <<<"$OUT" && ok "grupo removido da pasta" || bad "remover grupo da pasta" "$OUT"
act x renameGroupFolder "{\"folderId\":\"$FLD36\",\"name\":\"Diversão\",\"token\":\"$TOKEN_F36\"}"
expect_err "F36 não renomeia pasta de E36" "Pasta não encontrada"
act x renameGroupFolder "{\"folderId\":\"$FLD36\",\"name\":\"Diversão\",\"token\":\"$TOKEN_E36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
expect_eq "pasta renomeada" "['data']['folders'][0]['name']" "Diversão"
act x deleteGroupFolder "{\"folderId\":\"$FLD36\",\"token\":\"$TOKEN_E36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
expect_eq "pasta apagada" "['data']['folders'].__len__()" "0"
# Nota + apelido de amigo: set/get via getState, apagar com vazio.
act x setUserNote "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_F36\",\"note\":\"Anotação sobre F\"}"
expect_eq "nota ok" "['data']['ok']" "True"
act x setUserNote "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_E36\",\"note\":\"eu\"}"
expect_err "nota sobre si mesmo rejeitada" "si mesmo"
act x setFriendNickname "{\"token\":\"$TOKEN_E36\",\"friendUserId\":\"$UID_F36\",\"nickname\":\"Amigão\"}"
expect_eq "apelido de amigo ok" "['data']['ok']" "True"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
f=[m for m in g['members'] if m['userId']=='$UID_F36'][0]
assert f['note']=='Anotação sobre F' and f['friendNickname']=='Amigão', f
" <<<"$OUT" && ok "nota + apelido aparecem no membro" || bad "nota/apelido no membro" "$OUT"
act x setUserNote "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_F36\",\"note\":\"   \"}"
act x setFriendNickname "{\"token\":\"$TOKEN_E36\",\"friendUserId\":\"$UID_F36\",\"nickname\":\"\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
f=[m for m in g['members'] if m['userId']=='$UID_F36'][0]
assert f['note'] is None and f['friendNickname'] is None, f
" <<<"$OUT" && ok "nota + apelido apagados com vazio" || bad "apagar nota/apelido" "$OUT"
# Bloqueio: bloqueado não manda PV, não pede amizade, não liga; ignore não bloqueia.
act x blockUser "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_F36\",\"kind\":\"block\"}"
expect_eq "bloquear ok" "['data']['ok']" "True"
act x getState "{\"token\":\"$TOKEN_E36\"}"
expect_eq "blockedUserIds tem F36" "['data']['blockedUserIds'].__contains__('$UID_F36')" "True"
act x sendPv "{\"peerId\":\"$MID_E36\",\"text\":\"oi bloqueado\",\"token\":\"$TOKEN_F36\"}"
expect_err "bloqueado não manda PV" "bloqueou você"
act x sendFriendRequestByUserId "{\"token\":\"$TOKEN_F36\",\"userId\":\"$UID_E36\"}"
expect_err "bloqueado não pede amizade" "bloqueou você"
act x startCall "{\"token\":\"$TOKEN_F36\",\"targetUserId\":\"$UID_E36\"}"
expect_err "bloqueado não liga" "bloqueou você"
act x unblockUser "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_F36\"}"
act x sendPv "{\"peerId\":\"$MID_E36\",\"text\":\"oi desbloqueado\",\"token\":\"$TOKEN_F36\"}"
expect_eq "desbloqueado manda PV" "['data']['ok']" "True"
act x blockUser "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_F36\",\"kind\":\"ignore\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
expect_eq "ignoredUserIds tem F36" "['data']['ignoredUserIds'].__contains__('$UID_F36')" "True"
act x sendPv "{\"peerId\":\"$MID_E36\",\"text\":\"oi ignorado (passa)\",\"token\":\"$TOKEN_F36\"}"
expect_eq "ignore NÃO bloqueia PV" "['data']['ok']" "True"
act x unblockUser "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_F36\"}"
# Perfil por servidor: apelido aparece no name, baseName preservado; só admin muda o alheio.
act x setMyServerProfile "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\",\"nickname\":\"Chefe\",\"avatarUrl\":null}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
me=[m for m in g['members'] if m['isSelf']][0]
assert me['name']=='Chefe' and me['baseName']=='Usuário E36', me
assert g['myServerProfile']['nickname']=='Chefe', g['myServerProfile']
" <<<"$OUT" && ok "meu apelido por servidor aparece no name" || bad "apelido por servidor (meu)" "$OUT"
act x setServerNickname "{\"token\":\"$TOKEN_F36\",\"groupId\":\"$GID36\",\"targetUserId\":\"$UID_E36\",\"nickname\":\"X\"}"
expect_err "F36 não muda apelido (só admin)" "Só o admin"
act x setServerNickname "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\",\"targetUserId\":\"$UID_F36\",\"nickname\":\"Parceiro\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
f=[m for m in g['members'] if m['userId']=='$UID_F36'][0]
assert f['name']=='Parceiro' and f['baseName']=='Usuário F36', f
" <<<"$OUT" && ok "admin muda apelido do membro (name/baseName)" || bad "apelido por servidor (admin)" "$OUT"
act x setServerNickname "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\",\"targetUserId\":\"$UID_F36\",\"nickname\":\"\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
f=[m for m in g['members'] if m['userId']=='$UID_F36'][0]
assert f['name']=='Usuário F36', f
" <<<"$OUT" && ok "apelido do membro limpo com vazio" || bad "limpar apelido do membro" "$OUT"
act x setMyServerProfile "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\",\"nickname\":null,\"avatarUrl\":null}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
me=[m for m in g['members'] if m['isSelf']][0]
assert me['name']=='Usuário E36' and g['myServerProfile']['nickname'] is None, (me, g['myServerProfile'])
" <<<"$OUT" && ok "meu perfil por servidor limpo" || bad "limpar meu perfil por servidor" "$OUT"
# Convidar para o grupo por PV + editar o grupo (só admin).
act x inviteUserToGroup "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\",\"targetUserId\":\"$UID_F36\"}"
expect_eq "convidar para o grupo ok" "['data']['ok']" "True"
act x listPv "{\"peerId\":\"$MID_E36\",\"token\":\"$TOKEN_F36\"}"
python3 -c "
import sys,json
ms=json.load(sys.stdin)['data']['messages']
last=ms[-1]['text']
assert 'Grupo 36' in last and ('/invite/$CODE36' in last), last
" <<<"$OUT" && ok "PV do convite tem nome do grupo + link" || bad "PV do convite" "$OUT"
act x updateGroup "{\"token\":\"$TOKEN_F36\",\"groupId\":\"$GID36\",\"name\":\"Novo Nome\"}"
expect_err "F36 não edita o grupo" "Só o admin"
act x updateGroup "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\",\"name\":\"Grupo 36 Novo\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
assert g['name']=='Grupo 36 Novo', g
" <<<"$OUT" && ok "admin renomeia o grupo" || bad "renomear grupo" "$OUT"
# Silêncio/notificações/esconder silenciados (set + get via getState).
MUTE_UNTIL=$(( $(date +%s)*1000 + 7200000 ))
act x setGroupMute "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\",\"mutedUntil\":$MUTE_UNTIL}"
expect_eq "silenciar grupo ok" "['data']['ok']" "True"
act x setGroupNotifications "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\",\"level\":\"mentions\"}"
expect_eq "notificações mentions ok" "['data']['ok']" "True"
act x setHideMutedChannels "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\",\"hide\":true}"
expect_eq "esconder silenciados ok" "['data']['ok']" "True"
act x setRoomMuted "{\"token\":\"$TOKEN_E36\",\"roomId\":\"$RID36\",\"muted\":true}"
expect_eq "silenciar sala ok" "['data']['ok']" "True"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
assert g['mySettings']['mutedUntil']==$MUTE_UNTIL, g['mySettings']
assert g['mySettings']['notifications']=='mentions', g['mySettings']
assert g['mySettings']['hideMutedChannels'] is True, g['mySettings']
r=[x for x in g['rooms'] if x['id']=='$RID36'][0]
assert r['muted'] is True, r
" <<<"$OUT" && ok "mySettings + sala silenciada no estado" || bad "mySettings/sala silenciada" "$OUT"
act x setGroupMute "{\"token\":\"$TOKEN_D\",\"groupId\":\"$GID36\",\"mutedUntil\":null}"
expect_err "não-membro não silencia o grupo" "não é membro"
# Marcar como lida: unread some.
act x sendMessage "{\"groupId\":\"$GID36\",\"roomId\":\"$RID36\",\"text\":\"Mensagem para ler\",\"token\":\"$TOKEN_F36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
r=[x for x in g['rooms'] if x['id']=='$RID36'][0]
assert r['unread'] is True and r['lastMessageAt'] is not None, r
" <<<"$OUT" && ok "sala com mensagem nova fica unread" || bad "unread após mensagem" "$OUT"
act x markRoomRead "{\"token\":\"$TOKEN_E36\",\"roomId\":\"$RID36\"}"
expect_eq "marcar sala como lida ok" "['data']['ok']" "True"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
r=[x for x in g['rooms'] if x['id']=='$RID36'][0]
assert r['unread'] is False, r
" <<<"$OUT" && ok "unread some após markRoomRead" || bad "unread após markRoomRead" "$OUT"
act x sendMessage "{\"groupId\":\"$GID36\",\"roomId\":\"$RID36\",\"text\":\"Outra mensagem\",\"token\":\"$TOKEN_F36\"}"
act x markGroupRead "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\"}"
expect_eq "marcar grupo como lido ok" "['data']['ok']" "True"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
assert all(r['unread'] is False for r in g['rooms']), g['rooms']
" <<<"$OUT" && ok "unread some após markGroupRead" || bad "unread após markGroupRead" "$OUT"
# Mover usuário na voz: sinal "move" e "disconnect" chegam via signalPoll.
act x voiceJoin "{\"roomId\":\"$RID36\",\"peerId\":\"peer-f36\",\"displayName\":\"Usuário F36\",\"pawn\":\"👤\",\"token\":\"$TOKEN_F36\"}"
python3 -c "
import sys,json
ps=json.load(sys.stdin)['data']['participants']
assert any(p['userId']=='$UID_F36' for p in ps), ps
" <<<"$OUT" && ok "voiceJoin grava userId no participante" || bad "voiceJoin userId" "$OUT"
act x moveVoiceUser "{\"token\":\"$TOKEN_F36\",\"groupId\":\"$GID36\",\"targetUserId\":\"$UID_E36\",\"toRoomId\":\"$RID36B\"}"
expect_err "F36 não move usuário na voz" "Só o admin ou quem tem permissão"
act x moveVoiceUser "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\",\"targetUserId\":\"$UID_E36\",\"toRoomId\":\"$RID36B\"}"
expect_err "mover quem não está na voz rejeitado" "não está em nenhuma sala de voz"
act x moveVoiceUser "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\",\"targetUserId\":\"$UID_F36\",\"toRoomId\":\"$RID36B\"}"
expect_eq "mover F36 para a Sala Extra ok" "['data']['ok']" "True"
act x signalPoll "{\"roomId\":\"$RID36\",\"peerId\":\"peer-f36\",\"sinceId\":0,\"token\":\"$TOKEN_F36\"}"
LAST_SIG=$(python3 -c "import sys,json; ss=json.load(sys.stdin)['data']['signals']; print(ss[-1]['id'])" <<<"$OUT")
python3 -c "
import sys,json
ss=json.load(sys.stdin)['data']['signals']
assert any(s['kind']=='move' and json.loads(s['payload'])=={'toRoomId':'$RID36B'} for s in ss), ss
" <<<"$OUT" && ok "sinal move entregue na sala atual" || bad "sinal move" "$OUT"
act x moveVoiceUser "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\",\"targetUserId\":\"$UID_F36\",\"toRoomId\":null}"
expect_eq "desconectar F36 da voz ok" "['data']['ok']" "True"
# 1.0.7.1: o move do servidor já trocou a linha do alvo para a Sala
# Extra — o sinal de disconnect vai para a sala onde o alvo está (é
# para onde o cliente dele passa a dar poll depois de processar o
# move), e não mais para a sala antiga.
act x signalPoll "{\"roomId\":\"$RID36B\",\"peerId\":\"peer-f36\",\"sinceId\":$LAST_SIG,\"token\":\"$TOKEN_F36\"}"
python3 -c "
import sys,json
ss=json.load(sys.stdin)['data']['signals']
assert any(s['kind']=='disconnect' for s in ss), ss
" <<<"$OUT" && ok "sinal disconnect entregue" || bad "sinal disconnect" "$OUT"
act x voiceLeave "{\"roomId\":\"$RID36\",\"peerId\":\"peer-f36\",\"token\":\"$TOKEN_F36\"}"
expect_eq "F36 sai da voz (limpeza)" "['data']['ok']" "True"
# Chamada 1:1: start/respond/accept/end + duplicata + voz na sala da chamada.
act x startCall "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_F36\"}"
CALL36=$(has "['data']['callId']")
[ -n "$CALL36" ] && [ "$CALL36" != "None" ] && ok "chamada criada ($CALL36)" || bad "startCall" "$OUT"
act x startCall "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_F36\"}"
expect_eq "chamada duplicada devolve o mesmo callId" "['data']['callId']" "$CALL36"
act x respondCall "{\"token\":\"$TOKEN_E36\",\"callId\":\"$CALL36\",\"accept\":true}"
expect_err "quem ligou não responde a própria chamada" "Só quem recebeu"
act x listNotifications "{\"token\":\"$TOKEN_F36\"}"
python3 -c "
import sys,json
ns=json.load(sys.stdin)['data']['notifications']
assert any(n['kind']=='call-invite' and '$CALL36' in n['payload'] for n in ns), ns
" <<<"$OUT" && ok "convite da chamada chega nas notificações" || bad "call-invite na lista" "$OUT"
act x respondCall "{\"token\":\"$TOKEN_F36\",\"callId\":\"$CALL36\",\"accept\":true}"
expect_eq "F36 aceita a chamada" "['data']['status']" "accepted"
act x voiceJoin "{\"roomId\":\"call-$CALL36\",\"peerId\":\"peer-e36\",\"displayName\":\"Usuário E36\",\"pawn\":\"👤\",\"token\":\"$TOKEN_E36\"}"
act x voiceJoin "{\"roomId\":\"call-$CALL36\",\"peerId\":\"peer-f36\",\"displayName\":\"Usuário F36\",\"pawn\":\"👤\",\"token\":\"$TOKEN_F36\"}"
python3 -c "
import sys,json
ps=json.load(sys.stdin)['data']['participants']
assert len(ps)==2 and {p['userId'] for p in ps}=={'$UID_E36','$UID_F36'}, ps
" <<<"$OUT" && ok "voz na sala da chamada: 2 participantes com userId" || bad "voz na chamada" "$OUT"
act x signalSend "{\"roomId\":\"call-$CALL36\",\"fromPeer\":\"peer-e36\",\"toPeer\":\"peer-f36\",\"kind\":\"offer\",\"payload\":\"{\\\"type\\\":\\\"offer\\\"}\",\"token\":\"$TOKEN_E36\"}"
expect_eq "sinal na sala da chamada ok" "['data']['ok']" "True"
act x signalPoll "{\"roomId\":\"call-$CALL36\",\"peerId\":\"peer-f36\",\"sinceId\":0,\"token\":\"$TOKEN_F36\"}"
expect_eq "sinal da chamada chega" "['data']['signals'].__len__()" "1"
act x endCall "{\"token\":\"$TOKEN_E36\",\"callId\":\"$CALL36\"}"
expect_eq "encerrar chamada ok" "['data']['ok']" "True"
python3 - <<PYEOF
import sqlite3
c = sqlite3.connect("$DB")
n = c.execute("select count(*) from voice_signals where room_id=? and kind='call-end'", ("call-$CALL36",)).fetchone()[0]
assert n == 1, n
n2 = c.execute("select count(*) from voice_participants where room_id=?", ("call-$CALL36",)).fetchone()[0]
assert n2 == 0, n2
print("call-end ok")
PYEOF
[ "$?" == "0" ] && ok "endCall: sinal call-end + participantes limpos" || bad "endCall no banco" ""
act x startCall "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_F36\"}"
CALL36B=$(has "['data']['callId']")
[ "$CALL36B" != "$CALL36" ] && [ -n "$CALL36B" ] && ok "nova chamada após encerrar tem outro id" || bad "nova chamada id" "$CALL36B"
act x respondCall "{\"token\":\"$TOKEN_F36\",\"callId\":\"$CALL36B\",\"accept\":false}"
expect_eq "F36 recusa a segunda chamada" "['data']['status']" "declined"
act x startCall "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_E36\"}"
expect_err "ligar para si mesmo rejeitado" "si mesmo"
# Pedido de transmissão: send/respond + payload; sem grupo/amizade rejeitado.
act x requestStream "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_F36\",\"groupId\":\"$GID36\",\"roomId\":\"$RID36\"}"
NTF36=$(has "['data']['notificationId']")
[ -n "$NTF36" ] && [ "$NTF36" != "None" ] && ok "pedido de transmissão criado ($NTF36)" || bad "requestStream" "$OUT"
act x listNotifications "{\"token\":\"$TOKEN_F36\"}"
python3 -c "
import sys,json
ns=json.load(sys.stdin)['data']['notifications']
assert any(n['id']=='$NTF36' and n['kind']=='stream-request' for n in ns), ns
" <<<"$OUT" && ok "pedido aparece nas notificações de F36" || bad "stream-request na lista" "$OUT"
act x respondStreamRequest "{\"token\":\"$TOKEN_F36\",\"notificationId\":\"$NTF36\",\"accept\":true}"
expect_eq "responder stream: fromUserId" "['data']['payload']['fromUserId']" "$UID_E36"
expect_eq "responder stream: groupId" "['data']['payload']['groupId']" "$GID36"
act x respondStreamRequest "{\"token\":\"$TOKEN_F36\",\"notificationId\":\"$NTF36\",\"accept\":true}"
expect_err "responder stream duas vezes rejeitado" "já foi respondido"
act x requestStream "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_E36\"}"
expect_err "pedir stream para si mesmo rejeitado" "si mesmo"
act x requestStream "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_D\"}"
expect_err "pedir stream sem grupo/amizade rejeitado" "compartilhar um grupo ou serem amigos"
act x dismissNotification "{\"token\":\"$TOKEN_E36\",\"notificationId\":\"$NTF36\"}"
expect_err "dispensar notificação alheia rejeitado" "não encontrada"
# Dispensar notificação: some da lista de pendentes.
act x listNotifications "{\"token\":\"$TOKEN_F36\"}"
NTF_CALL2=$(python3 -c "
import sys,json
ns=json.load(sys.stdin)['data']['notifications']
xs=[n['id'] for n in ns if n['kind']=='call-invite' and '$CALL36B' in n['payload']]
print(xs[0] if xs else '')
" <<<"$OUT")
[ -n "$NTF_CALL2" ] && ok "convite da 2ª chamada na lista ($NTF_CALL2)" || bad "convite 2ª chamada" "$OUT"
act x dismissNotification "{\"token\":\"$TOKEN_F36\",\"notificationId\":\"$NTF_CALL2\"}"
expect_eq "dispensar notificação ok" "['data']['ok']" "True"
act x listNotifications "{\"token\":\"$TOKEN_F36\"}"
python3 -c "
import sys,json
ns=json.load(sys.stdin)['data']['notifications']
assert all(n['id']!='$NTF_CALL2' for n in ns), ns
" <<<"$OUT" && ok "notificação dispensada some da lista" || bad "dismiss na lista" "$OUT"
# Denúncia de servidor: reportar, listar (só admin) e resolver.
act x reportServer "{\"token\":\"$TOKEN_F36\",\"groupId\":\"$GID36\",\"reason\":\"Teste de denúncia\",\"details\":\"detalhes\"}"
REP36=$(has "['data']['reportId']")
[ -n "$REP36" ] && [ "$REP36" != "None" ] && ok "denúncia criada ($REP36)" || bad "reportServer" "$OUT"
act x listServerReports "{\"token\":\"$TOKEN_F36\",\"groupId\":\"$GID36\"}"
expect_err "F36 não lista denúncias (só admin)" "Só o admin"
act x listServerReports "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\"}"
expect_eq "admin lista 1 denúncia" "['data']['reports'].__len__()" "1"
expect_eq "denúncia: relator" "['data']['reports'][0]['reporterName']" "Usuário F36"
expect_eq "denúncia: motivo" "['data']['reports'][0]['reason']" "Teste de denúncia"
act x resolveServerReport "{\"token\":\"$TOKEN_F36\",\"groupId\":\"$GID36\",\"reportId\":\"$REP36\",\"status\":\"resolved\"}"
expect_err "F36 não resolve denúncia" "Só o admin"
act x resolveServerReport "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\",\"reportId\":\"$REP36\",\"status\":\"resolved\"}"
expect_eq "admin resolve denúncia" "['data']['ok']" "True"
act x listServerReports "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\"}"
expect_eq "denúncia resolvida" "['data']['reports'][0]['status']" "resolved"
# Exportação LGPD com as seções novas (1.0.6).
act x setUserNote "{\"token\":\"$TOKEN_E36\",\"targetUserId\":\"$UID_F36\",\"note\":\"Nota para exportar\"}"
act x exportMyData "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
for k in ['notes','friendNicknames','blocks','serverProfiles','groupSettings','roomSettings','readState','myEvents','myRsvps','folders','myReports','calls','notifications']:
    assert k in d, k
assert any(n['targetUserId']=='$UID_F36' for n in d['notes']), d['notes']
assert len(d['calls'])==2, d['calls']
" <<<"$OUT" && ok "exportMyData: seções 1.0.6 + nota + 2 chamadas" || bad "exportMyData 1.0.6" "$OUT"
# Sair do grupo / transferir admin: membro sai, único admin é rejeitado, transferência resolve.
act x leaveGroup "{\"token\":\"$TOKEN_F36\",\"groupId\":\"$GID36\"}"
act x getState "{\"token\":\"$TOKEN_F36\"}"
expect_eq "F36 saiu do grupo" "['data']['groups'].__len__()" "0"
act x joinByInvite "{\"code\":\"$CODE36\",\"token\":\"$TOKEN_F36\"}"
expect_eq "F36 volta ao grupo" "['data']['groupId']" "$GID36"
act x leaveGroup "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\"}"
expect_err "único admin não sai" "único admin"
act x transferAdmin "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\",\"targetUserId\":\"$UID_F36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
assert g['isAdmin'] is False, g
" <<<"$OUT" && ok "E36 deixa de ser admin após transferir" || bad "transferAdmin (E36)" "$OUT"
act x getState "{\"token\":\"$TOKEN_F36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
assert g['isAdmin'] is True, g
" <<<"$OUT" && ok "F36 passa a ser admin" || bad "transferAdmin (F36)" "$OUT"
act x leaveGroup "{\"token\":\"$TOKEN_E36\",\"groupId\":\"$GID36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
expect_eq "E36 saiu após transferir o admin" "['data']['groups'].__len__()" "0"
act x joinByInvite "{\"code\":\"$CODE36\",\"token\":\"$TOKEN_E36\"}"
expect_eq "E36 volta ao grupo" "['data']['groupId']" "$GID36"
act x transferAdmin "{\"token\":\"$TOKEN_F36\",\"groupId\":\"$GID36\",\"targetUserId\":\"$UID_E36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
assert g['isAdmin'] is True, g
" <<<"$OUT" && ok "admin volta para E36" || bad "transferAdmin de volta" "$OUT"
act x leaveGroup "{\"token\":\"$TOKEN_F36\",\"groupId\":\"$GID36\"}"
act x getState "{\"token\":\"$TOKEN_F36\"}"
expect_eq "F36 sai (E36 é admin de novo)" "['data']['groups'].__len__()" "0"
act x joinByInvite "{\"code\":\"$CODE36\",\"token\":\"$TOKEN_F36\"}"
expect_eq "F36 volta ao grupo (final)" "['data']['groupId']" "$GID36"
# Apagar sala (admin) e exclusão de conta com as linhas novas (1.0.6).
act x deleteRoom "{\"groupId\":\"$GID36\",\"roomId\":\"$RID36B\",\"token\":\"$TOKEN_E36\"}"
act x getState "{\"token\":\"$TOKEN_E36\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID36'][0]
assert len(g['rooms'])==1, g['rooms']
" <<<"$OUT" && ok "admin apaga a sala extra" || bad "apagar sala extra" "$OUT"
act x registerAccount '{"displayName":"Usuário G36","username":"usuario_g36","email":"g36@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_G36=$(has "['data']['token']")
UID_G36=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_g36'\").fetchone()[0])")
act x setUserNote "{\"token\":\"$TOKEN_G36\",\"targetUserId\":\"$UID_E36\",\"note\":\"nota de G\"}"
act x createGroupFolder "{\"name\":\"Pasta G\",\"token\":\"$TOKEN_G36\"}"
act x blockUser "{\"token\":\"$TOKEN_G36\",\"targetUserId\":\"$UID_E36\",\"kind\":\"block\"}"
act x deleteMyAccount "{\"token\":\"$TOKEN_G36\",\"confirm\":true}"
expect_eq "G36 exclui a conta" "['data']['ok']" "True"
python3 - <<PYEOF
import sqlite3
c = sqlite3.connect("$DB")
checks = [
    ("users", "id", "$UID_G36"),
    ("user_notes", "owner_id", "$UID_G36"),
    ("user_notes", "target_user_id", "$UID_G36"),
    ("friend_nicknames", "owner_id", "$UID_G36"),
    ("user_blocks", "blocker_id", "$UID_G36"),
    ("user_blocks", "blocked_user_id", "$UID_G36"),
    ("member_profiles", "user_id", "$UID_G36"),
    ("user_group_settings", "user_id", "$UID_G36"),
    ("user_room_settings", "user_id", "$UID_G36"),
    ("user_room_read", "user_id", "$UID_G36"),
    ("event_rsvps", "user_id", "$UID_G36"),
    ("group_folders", "user_id", "$UID_G36"),
    ("server_reports", "reporter_id", "$UID_G36"),
    ("calls", "caller_id", "$UID_G36"),
    ("calls", "callee_id", "$UID_G36"),
    ("notifications", "user_id", "$UID_G36"),
]
for t, col, val in checks:
    n = c.execute(f"select count(*) from {t} where {col}=?", (val,)).fetchone()[0]
    assert n == 0, (t, col, n)
print("deleteMyAccount 1.0.6 ok")
PYEOF
[ "$?" == "0" ] && ok "deleteMyAccount apaga as linhas novas da conta" || bad "deleteMyAccount 1.0.6" ""

# 15. banco sem dados de demonstração: só o grupo criado
python3 - <<PYEOF
import sqlite3
c = sqlite3.connect("$DB")
print("users:", c.execute("select count(*) from users").fetchone()[0])
print("groups:", [r[0] for r in c.execute("select name from groups")])
print("messages:", c.execute("select count(*) from messages").fetchone()[0])
row = c.execute("select coins from profile").fetchone()
print("profile coins:", row[0] if row else None)
PYEOF

# 37. Voz + transmissão 1.0.7 (Bug 1 e Bug 2): shares simultâneos,
# sinais offer/ICE, rejoin limpo sem sinais velhos.
# Setup próprio: G37 cria o grupo (admin), H37 entra pelo convite.
act x registerAccount '{"displayName":"Usuário G37","username":"usuario_g37","email":"g37@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_G37=$(has "['data']['token']")
[ -n "$TOKEN_G37" ] && [ "$TOKEN_G37" != "None" ] && ok "G37 registrado (§37)" || bad "G37 registrado (§37)" "$OUT"
act x registerAccount '{"displayName":"Usuário H37","username":"usuario_h37","email":"h37@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_H37=$(has "['data']['token']")
[ -n "$TOKEN_H37" ] && [ "$TOKEN_H37" != "None" ] && ok "H37 registrado (§37)" || bad "H37 registrado (§37)" "$OUT"
act x createGroup '{"name":"Grupo 37","icon":"🧪","tier":"standard","token":"'$TOKEN_G37'"}'
GID37=$(has "['data']['groupId']"); CODE37=$(has "['data']['inviteCode']")
[ -n "$GID37" ] && ok "grupo §37 criado" || bad "grupo §37" "$OUT"
act x joinByInvite "{\"code\":\"$CODE37\",\"token\":\"$TOKEN_H37\"}"
expect_eq "H37 entra no grupo (§37)" "['data']['groupId']" "$GID37"
act x getState "{\"token\":\"$TOKEN_G37\"}"
RID37=$(python3 -c "import sys,json; d=json.load(sys.stdin); print([r['id'] for g in d['data']['groups'] if g['id']=='$GID37' for r in g['rooms']][0])" <<<"$OUT" 2>/dev/null)
[ -n "$RID37" ] && ok "sala §37: $RID37" || bad "sala §37" "$OUT"
PEER_G="peer-g37"; PEER_H="peer-h37"
# Os dois entram na voz.
act x voiceJoin "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_G\",\"displayName\":\"Usuário G37\",\"pawn\":\"🦊\",\"token\":\"$TOKEN_G37\"}"
expect_eq "G37 entra na voz (§37)" "['data']['participants'].__len__()" "1"
act x voiceJoin "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_H\",\"displayName\":\"Usuário H37\",\"pawn\":\"🐺\",\"token\":\"$TOKEN_H37\"}"
expect_eq "H37 entra na voz (§37): 2 na sala" "['data']['participants'].__len__()" "2"
# Shares simultâneos (Bug 1): os dois marcam sharing=true e os dois
# continuam sharing=true na presença — o servidor não restringe a um
# único sharer por sala (a flag é por participante).
act x voiceHeartbeat "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_G\",\"muted\":false,\"sharing\":true,\"token\":\"$TOKEN_G37\"}"
act x voiceHeartbeat "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_H\",\"muted\":false,\"sharing\":true,\"token\":\"$TOKEN_H37\"}"
act x voiceParticipants "{\"roomId\":\"$RID37\",\"token\":\"$TOKEN_G37\"}"
python3 -c "
import sys,json
ps=json.load(sys.stdin)['data']['participants']
assert len(ps)==2, ps
assert all(p['sharing'] for p in ps), ps
" <<<"$OUT" && ok "shares simultâneos: os dois sharing=true (§37)" || bad "shares simultâneos" "$OUT"
# Sinais (Bug 2): offer de G para H chega no poll de H; ICE de H para G
# chega no poll de G — o canal de sinalização entrega os dois sentidos.
act x signalSend "{\"roomId\":\"$RID37\",\"fromPeer\":\"$PEER_G\",\"toPeer\":\"$PEER_H\",\"kind\":\"offer\",\"payload\":\"sdp-oferta-teste\",\"token\":\"$TOKEN_G37\"}"
expect_eq "signalSend offer ok (§37)" "['data']['ok']" "True"
act x signalPoll "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_H\",\"sinceId\":0,\"token\":\"$TOKEN_H37\"}"
python3 -c "
import sys,json
ss=json.load(sys.stdin)['data']['signals']
assert len(ss)==1 and ss[0]['kind']=='offer' and ss[0]['payload']=='sdp-oferta-teste' and ss[0]['fromPeer']=='$PEER_G', ss
" <<<"$OUT" && ok "H37 recebe a offer de G37 no poll (§37)" || bad "poll offer" "$OUT"
act x signalSend "{\"roomId\":\"$RID37\",\"fromPeer\":\"$PEER_H\",\"toPeer\":\"$PEER_G\",\"kind\":\"ice\",\"payload\":\"ice-candidato-teste\",\"token\":\"$TOKEN_H37\"}"
act x signalPoll "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_G\",\"sinceId\":0,\"token\":\"$TOKEN_G37\"}"
python3 -c "
import sys,json
ss=json.load(sys.stdin)['data']['signals']
assert len(ss)==1 and ss[0]['kind']=='ice' and ss[0]['payload']=='ice-candidato-teste', ss
" <<<"$OUT" && ok "G37 recebe o ICE de H37 no poll (§37)" || bad "poll ice" "$OUT"
# Rejoin limpo (Bug 2): H sai — some da presença e os sinais de/para
# ele somem; ao entrar de novo, a presença volta com 2 e o poll dele
# vem vazio (sinais velhos apagados no voiceJoin, não reprocessados).
act x voiceLeave "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_H\",\"token\":\"$TOKEN_H37\"}"
expect_eq "H37 sai da voz (§37)" "['data']['ok']" "True"
act x voiceParticipants "{\"roomId\":\"$RID37\",\"token\":\"$TOKEN_G37\"}"
expect_eq "só G37 na voz após a saída (§37)" "['data']['participants'].__len__()" "1"
act x signalPoll "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_G\",\"sinceId\":0,\"token\":\"$TOKEN_G37\"}"
python3 -c "
import sys,json
ss=json.load(sys.stdin)['data']['signals']
assert ss==[], ss
" <<<"$OUT" && ok "sinais de H37 apagados na saída (§37)" || bad "sinais após leave" "$OUT"
act x voiceJoin "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_H\",\"displayName\":\"Usuário H37\",\"pawn\":\"🐺\",\"token\":\"$TOKEN_H37\"}"
expect_eq "H37 volta à voz (§37): 2 na sala" "['data']['participants'].__len__()" "2"
act x signalPoll "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_H\",\"sinceId\":0,\"token\":\"$TOKEN_H37\"}"
python3 -c "
import sys,json
ss=json.load(sys.stdin)['data']['signals']
assert ss==[], ss
" <<<"$OUT" && ok "poll de H37 vazio após o rejoin (§37)" || bad "poll após rejoin" "$OUT"
# Sharing é por participante e sobrevive ao rejoin quando re-anunciado
# (o heartbeat do cliente reenvia o estado a cada 4 s): G para de
# transmitir e H continua transmitindo.
act x voiceHeartbeat "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_H\",\"muted\":false,\"sharing\":true,\"token\":\"$TOKEN_H37\"}"
act x voiceHeartbeat "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_G\",\"muted\":false,\"sharing\":false,\"token\":\"$TOKEN_G37\"}"
act x voiceParticipants "{\"roomId\":\"$RID37\",\"token\":\"$TOKEN_G37\"}"
python3 -c "
import sys,json
ps={p['peerId']: p for p in json.load(sys.stdin)['data']['participants']}
assert ps['$PEER_G']['sharing'] is False, ps
assert ps['$PEER_H']['sharing'] is True, ps
" <<<"$OUT" && ok "sharing independente por participante (§37)" || bad "sharing independente" "$OUT"
act x voiceLeave "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_G\",\"token\":\"$TOKEN_G37\"}"
act x voiceLeave "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_H\",\"token\":\"$TOKEN_H37\"}"

# 38. Voz + sinalização 1.0.7.1: peer pertence ao dono, sinais de
# controle só do servidor, rejoin zera sharing, present:false após
# sair, chamada sem grupo em comum, ringing expira em 60 s.
UID_G37=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_g37'\").fetchone()[0])")
UID_H37=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_h37'\").fetchone()[0])")
# Os dois entram na voz de novo.
act x voiceJoin "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_G\",\"displayName\":\"Usuário G37\",\"pawn\":\"🦊\",\"token\":\"$TOKEN_G37\"}"
act x voiceJoin "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_H\",\"displayName\":\"Usuário H37\",\"pawn\":\"🐺\",\"token\":\"$TOKEN_H37\"}"
# 1. peerId de outro usuário não pode ser usado: tirar da voz, enviar
# sinal com o fromPeer dele, nem ler os sinais dele.
act x voiceLeave "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_G\",\"token\":\"$TOKEN_H37\"}"
expect_err "H37 não tira G37 da voz (§38)" "Este peer pertence a outro usuário"
act x signalSend "{\"roomId\":\"$RID37\",\"fromPeer\":\"$PEER_G\",\"toPeer\":\"$PEER_H\",\"kind\":\"offer\",\"payload\":\"sdp-falso\",\"token\":\"$TOKEN_H37\"}"
expect_err "H37 não envia sinal como peer de G37 (§38)" "Este peer pertence a outro usuário"
act x signalPoll "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_G\",\"sinceId\":0,\"token\":\"$TOKEN_H37\"}"
expect_err "H37 não lê sinais de G37 (§38)" "Este peer pertence a outro usuário"
# 2. sinais de controle (move/disconnect/call-end) rejeitados do cliente.
act x signalSend "{\"roomId\":\"$RID37\",\"fromPeer\":\"$PEER_G\",\"toPeer\":\"$PEER_H\",\"kind\":\"disconnect\",\"payload\":\"{}\",\"token\":\"$TOKEN_G37\"}"
expect_err "cliente não forja disconnect (§38)" "Sinais de controle só podem ser enviados pelo servidor"
act x signalSend "{\"roomId\":\"$RID37\",\"fromPeer\":\"$PEER_G\",\"toPeer\":\"$PEER_H\",\"kind\":\"call-end\",\"payload\":\"{}\",\"token\":\"$TOKEN_G37\"}"
expect_err "cliente não forja call-end (§38)" "Sinais de controle só podem ser enviados pelo servidor"
# 3. sinal entregue some do banco (o poll apaga o que entregou).
act x signalSend "{\"roomId\":\"$RID37\",\"fromPeer\":\"$PEER_G\",\"toPeer\":\"$PEER_H\",\"kind\":\"offer\",\"payload\":\"sdp-oferta-38\",\"token\":\"$TOKEN_G37\"}"
act x signalPoll "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_H\",\"sinceId\":0,\"token\":\"$TOKEN_H37\"}"
expect_eq "H37 recebe a offer (§38)" "['data']['signals'].__len__()" "1"
act x signalPoll "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_H\",\"sinceId\":0,\"token\":\"$TOKEN_H37\"}"
expect_eq "segundo poll vem vazio: sinal entregue foi apagado (§38)" "['data']['signals'].__len__()" "0"
# 4. rejoin zera sharing (sessão anterior pode ter crashado transmitindo).
act x voiceHeartbeat "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_G\",\"muted\":false,\"sharing\":true,\"token\":\"$TOKEN_G37\"}"
act x voiceJoin "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_G\",\"displayName\":\"Usuário G37\",\"pawn\":\"🦊\",\"token\":\"$TOKEN_G37\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
assert d['present'] is True, d
ps={p['peerId']: p for p in d['participants']}
assert ps['$PEER_G']['sharing'] is False, ps
" <<<"$OUT" && ok "rejoin zera sharing e present true (§38)" || bad "rejoin zera sharing" "$OUT"
# 5. heartbeat após sair: present false (o cliente sai da UI da voz).
act x voiceLeave "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_G\",\"token\":\"$TOKEN_G37\"}"
act x voiceHeartbeat "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_G\",\"muted\":false,\"sharing\":false,\"token\":\"$TOKEN_G37\"}"
expect_eq "heartbeat após sair: present false (§38)" "['data']['present']" "False"
act x voiceLeave "{\"roomId\":\"$RID37\",\"peerId\":\"$PEER_H\",\"token\":\"$TOKEN_H37\"}"
# 6. chamada 1:1 exige grupo em comum ou amizade.
act x registerAccount '{"displayName":"Usuário I38","username":"usuario_i38","email":"i38@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_I38=$(has "['data']['token']")
UID_I38=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_i38'\").fetchone()[0])")
act x startCall "{\"token\":\"$TOKEN_G37\",\"targetUserId\":\"$UID_I38\"}"
expect_err "ligar sem grupo em comum rejeitado (§38)" "Vocês precisam compartilhar um grupo ou serem amigos para ligar"
# 7. ringing expira em 60 s: chamada velha não bloqueia a próxima.
act x startCall "{\"token\":\"$TOKEN_G37\",\"targetUserId\":\"$UID_H37\"}"
CALL38=$(has "['data']['callId']")
[ -n "$CALL38" ] && [ "$CALL38" != "None" ] && ok "chamada §38 criada ($CALL38)" || bad "startCall §38" "$OUT"
python3 -c "import sqlite3,time; c=sqlite3.connect('$DB'); c.execute(\"update calls set created_at=? where id=?\", (int(time.time()*1000)-61000, '$CALL38')); c.commit()"
act x startCall "{\"token\":\"$TOKEN_G37\",\"targetUserId\":\"$UID_H37\"}"
CALL38B=$(has "['data']['callId']")
[ -n "$CALL38B" ] && [ "$CALL38B" != "$CALL38" ] && ok "ringing expirado: nova chamada tem outro id (§38)" || bad "ringing expirou" "$CALL38B"
act x respondCall "{\"token\":\"$TOKEN_H37\",\"callId\":\"$CALL38\",\"accept\":true}"
expect_err "responder chamada expirada rejeitado (§38)" "A chamada expirou ou já foi respondida"
act x endCall "{\"token\":\"$TOKEN_G37\",\"callId\":\"$CALL38B\"}"
expect_eq "encerrar chamada nova ok (§38)" "['data']['ok']" "True"

# 39. Cargos, convites (regras do Discord), membro temporário, admin
# invisível, GIF (avatar/ícone/banner) e "sobre mim" — 1.0.9.
# Setup: A39 cria o grupo (admin), B39 entra pelo código legado,
# D39/E39/F39/G39/H39/I39 são convidados ao longo da seção.
act x registerAccount '{"displayName":"Usuário A39","username":"usuario_a39","email":"a39@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_A39=$(has "['data']['token']")
[ -n "$TOKEN_A39" ] && [ "$TOKEN_A39" != "None" ] && ok "A39 registrado (§39)" || bad "A39 registrado (§39)" "$OUT"
act x registerAccount '{"displayName":"Usuário B39","username":"usuario_b39","email":"b39@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_B39=$(has "['data']['token']")
[ -n "$TOKEN_B39" ] && [ "$TOKEN_B39" != "None" ] && ok "B39 registrado (§39)" || bad "B39 registrado (§39)" "$OUT"
act x registerAccount '{"displayName":"Usuário D39","username":"usuario_d39","email":"d39@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_D39=$(has "['data']['token']")
act x registerAccount '{"displayName":"Usuário E39","username":"usuario_e39","email":"e39@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_E39=$(has "['data']['token']")
act x registerAccount '{"displayName":"Usuário F39","username":"usuario_f39","email":"f39@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_F39=$(has "['data']['token']")
act x registerAccount '{"displayName":"Usuário G39","username":"usuario_g39","email":"g39@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_G39=$(has "['data']['token']")
act x registerAccount '{"displayName":"Usuário H39","username":"usuario_h39","email":"h39@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_H39=$(has "['data']['token']")
act x registerAccount '{"displayName":"Usuário I39","username":"usuario_i39","email":"i39@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_I39=$(has "['data']['token']")
[ -n "$TOKEN_D39" ] && [ -n "$TOKEN_E39" ] && [ -n "$TOKEN_F39" ] && [ -n "$TOKEN_G39" ] && [ -n "$TOKEN_H39" ] && [ -n "$TOKEN_I39" ] && ok "D39–I39 registrados (§39)" || bad "D39–I39 registrados (§39)" "$OUT"
UID_A39=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_a39'\").fetchone()[0])")
UID_B39=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_b39'\").fetchone()[0])")
UID_D39=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_d39'\").fetchone()[0])")
UID_E39=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_e39'\").fetchone()[0])")
UID_F39=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_f39'\").fetchone()[0])")
UID_G39=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_g39'\").fetchone()[0])")
UID_H39=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_h39'\").fetchone()[0])")
MID_B39="mem-$UID_B39"
act x createGroup '{"name":"Grupo 39","icon":"🧪","tier":"standard","token":"'$TOKEN_A39'"}'
GID39=$(has "['data']['groupId']"); CODE39=$(has "['data']['inviteCode']")
[ -n "$GID39" ] && ok "grupo §39 criado" || bad "grupo §39" "$OUT"
act x getState "{\"token\":\"$TOKEN_A39\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]
roles={r['name']: r for r in g['roles']}
assert set(roles)=={'Admin','VIP'}, roles
assert roles['Admin']['color']=='#f43f5e' and roles['Admin']['position']==0 and roles['Admin']['hoist'] is True, roles['Admin']
assert roles['Admin']['permissions'].get('manageRoles') is True and roles['Admin']['permissions'].get('createInvite') is True, roles['Admin']
assert roles['VIP']['color']=='#f59e0b', roles['VIP']
tags={t['name']: t for t in g['tags']}
assert tags['Admin']['color']=='rose' and tags['VIP']['color']=='amber', g['tags']
assert g['createdBy']=='$UID_A39' and g['ghostView'] is False, g
me=[m for m in g['members'] if m['userId']=='$UID_A39'][0]
assert set(me['roleIds'])=={roles['Admin']['id'],roles['VIP']['id']}, me
assert me['highestRoleColor']=='#f43f5e' and me['temporary'] is False, me
" <<<"$OUT" && ok "grupo nasce com cargos Admin+VIP, tags derivadas e criador (§39)" || bad "cargos iniciais" "$OUT"
RID39=$(python3 -c "import sys,json; d=json.load(sys.stdin); print([r['id'] for g in d['data']['groups'] if g['id']=='$GID39' for r in g['rooms']][0])" <<<"$OUT" 2>/dev/null)
act x joinByInvite "{\"code\":\"$CODE39\",\"token\":\"$TOKEN_B39\"}"
expect_eq "B39 entra pelo código legado (§39)" "['data']['groupId']" "$GID39"
expect_eq "join legado não é temporário (§39)" "['data']['temporary']" "False"
# Cargos: criar, atribuir, cor do cargo mais alto, permissão por cargo.
act x createRole "{\"groupId\":\"$GID39\",\"name\":\"Mod\",\"color\":\"#22c55e\",\"hoist\":true,\"permissions\":{\"createInvite\":true,\"moveMembers\":true},\"token\":\"$TOKEN_A39\"}"
ROLE_MOD=$(has "['data']['roleId']")
[ -n "$ROLE_MOD" ] && [ "$ROLE_MOD" != "None" ] && ok "createRole Mod (§39)" || bad "createRole Mod (§39)" "$OUT"
act x createRole "{\"groupId\":\"$GID39\",\"name\":\"SemPerm\",\"color\":\"#000000\",\"token\":\"$TOKEN_B39\"}"
expect_err "B39 sem manageRoles não cria cargo (§39)" "Só o admin ou quem tem permissão"
act x getState "{\"token\":\"$TOKEN_A39\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]
r=[x for x in g['roles'] if x['id']=='$ROLE_MOD'][0]
assert r['name']=='Mod' and r['color']=='#22c55e' and r['hoist'] is True, r
assert r['permissions'].get('createInvite') is True and r['permissions'].get('moveMembers') is True, r
assert r['permissions'].get('manageRoles') is not True, r
" <<<"$OUT" && ok "cargo Mod no estado com cor/hoist/permissões (§39)" || bad "cargo Mod no estado" "$OUT"
act x assignRole "{\"groupId\":\"$GID39\",\"memberId\":\"$MID_B39\",\"roleId\":\"$ROLE_MOD\",\"assign\":true,\"token\":\"$TOKEN_A39\"}"
act x getState "{\"token\":\"$TOKEN_B39\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]
me=[m for m in g['members'] if m['userId']=='$UID_B39'][0]
assert '$ROLE_MOD' in me['roleIds'] and '$ROLE_MOD' in me['tagIds'], me
# VIP sem cor no nome (1.0.15): B39 já tem o VIP (posição 1) desde a entrada,
# mas o VIP é selo universal e não pinta o nome — a cor mais alta é o verde
# do Mod (posição 2). O reorderRoles abaixo inverte a hierarquia (o VIP
# continua sem pintar o nome).
assert me['highestRoleColor']=='#22c55e', me
" <<<"$OUT" && ok "assignRole: B39 com Mod, cor mais alta é o Mod #22c55e (VIP não pinta o nome) (§39)" || bad "assignRole/cor mais alta" "$OUT"
# Permissão por cargo: B39 com createInvite cria convite; sem ela, não.
act x createInvite "{\"groupId\":\"$GID39\",\"expiresIn\":\"1h\",\"maxUses\":null,\"temporary\":false,\"token\":\"$TOKEN_B39\"}"
INV_B39=$(has "['data']['invite']['code']")
[ -n "$INV_B39" ] && [ "$INV_B39" != "None" ] && ok "B39 com createInvite cria convite (§39)" || bad "B39 criar convite" "$OUT"
act x setRolePermissions "{\"groupId\":\"$GID39\",\"roleId\":\"$ROLE_MOD\",\"permissions\":{\"createInvite\":false},\"token\":\"$TOKEN_A39\"}"
act x createInvite "{\"groupId\":\"$GID39\",\"expiresIn\":\"1h\",\"maxUses\":null,\"temporary\":false,\"token\":\"$TOKEN_B39\"}"
expect_err "B39 sem createInvite não cria convite (§39)" "Só o admin ou quem tem permissão"
# Editar, reordenar e apagar cargo; Admin protegido.
act x updateRole "{\"groupId\":\"$GID39\",\"roleId\":\"$ROLE_MOD\",\"name\":\"Moderador\",\"color\":\"#16a34a\",\"token\":\"$TOKEN_A39\"}"
act x getState "{\"token\":\"$TOKEN_A39\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]
r=[x for x in g['roles'] if x['id']=='$ROLE_MOD'][0]
assert r['name']=='Moderador' and r['color']=='#16a34a', r
" <<<"$OUT" && ok "updateRole renomeia e recolore (§39)" || bad "updateRole" "$OUT"
ADMIN39=$(python3 -c "import sys,json; d=json.load(sys.stdin); print([r['id'] for g in d['data']['groups'] if g['id']=='$GID39' for r in g['roles'] if r['name']=='Admin'][0])" <<<"$OUT" 2>/dev/null)
VIP39=$(python3 -c "import sys,json; d=json.load(sys.stdin); print([r['id'] for g in d['data']['groups'] if g['id']=='$GID39' for r in g['roles'] if r['name']=='VIP'][0])" <<<"$OUT" 2>/dev/null)
act x reorderRoles "{\"groupId\":\"$GID39\",\"roleIds\":[\"$ADMIN39\",\"$ROLE_MOD\",\"$VIP39\"],\"token\":\"$TOKEN_A39\"}"
act x getState "{\"token\":\"$TOKEN_A39\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]
pos={r['id']: r['position'] for r in g['roles']}
assert pos=={'$ADMIN39':0,'$ROLE_MOD':1,'$VIP39':2}, pos
" <<<"$OUT" && ok "reorderRoles define a hierarquia (§39)" || bad "reorderRoles" "$OUT"
act x createRole "{\"groupId\":\"$GID39\",\"name\":\"Admin\",\"color\":\"#ff0000\",\"token\":\"$TOKEN_A39\"}"
expect_err "criar segundo Admin rejeitado (§39)" "Já existe o cargo Admin"
act x updateRole "{\"groupId\":\"$GID39\",\"roleId\":\"$ADMIN39\",\"name\":\"Chefe\",\"token\":\"$TOKEN_A39\"}"
expect_err "renomear Admin rejeitado (§39)" "não pode ser renomeado"
act x deleteRole "{\"groupId\":\"$GID39\",\"roleId\":\"$ADMIN39\",\"token\":\"$TOKEN_A39\"}"
expect_err "apagar Admin rejeitado (§39)" "não pode ser apagado"
act x assignRole "{\"groupId\":\"$GID39\",\"memberId\":\"$MID_B39\",\"roleId\":\"$ROLE_MOD\",\"assign\":false,\"token\":\"$TOKEN_A39\"}"
act x deleteRole "{\"groupId\":\"$GID39\",\"roleId\":\"$ROLE_MOD\",\"token\":\"$TOKEN_A39\"}"
act x getState "{\"token\":\"$TOKEN_A39\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]
assert sorted(r['name'] for r in g['roles'])==['Admin','VIP'], g['roles']
me=[m for m in g['members'] if m['userId']=='$UID_B39'][0]
# VIP sem cor no nome (1.0.15): apagar o Mod deixa B39 só com o VIP, e
# só com o VIP o nome não tem cor de cargo (null) — o selo VIP continua.
assert me['roleIds']==['$VIP39'] and me['highestRoleColor'] is None, me
" <<<"$OUT" && ok "deleteRole remove o cargo e as atribuições (§39)" || bad "deleteRole" "$OUT"
# Compat da API antiga de tags (cria/atribui/apaga; Admin protegida).
act x createTag "{\"groupId\":\"$GID39\",\"name\":\"Legado\",\"color\":\"emerald\",\"token\":\"$TOKEN_A39\"}"
TAG_LEG=$(has "['data']['tagId']")
[ -n "$TAG_LEG" ] && [ "$TAG_LEG" != "None" ] && ok "createTag (compat) cria cargo (§39)" || bad "createTag compat" "$OUT"
act x toggleMemberTag "{\"groupId\":\"$GID39\",\"memberId\":\"$MID_B39\",\"tagId\":\"$TAG_LEG\",\"token\":\"$TOKEN_A39\"}"
act x getState "{\"token\":\"$TOKEN_A39\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]
assert any(t['id']=='$TAG_LEG' and t['name']=='Legado' and t['color']=='emerald' for t in g['tags']), g['tags']
assert any(r['id']=='$TAG_LEG' and r['color']=='#10b981' for r in g['roles']), g['roles']
me=[m for m in g['members'] if m['userId']=='$UID_B39'][0]
assert '$TAG_LEG' in me['tagIds'], me
" <<<"$OUT" && ok "toggleMemberTag (compat) atribui e espelha em tags/roles (§39)" || bad "toggleMemberTag compat" "$OUT"
act x deleteTag "{\"groupId\":\"$GID39\",\"tagId\":\"$TAG_LEG\",\"token\":\"$TOKEN_A39\"}"
act x deleteTag "{\"groupId\":\"$GID39\",\"tagId\":\"$ADMIN39\",\"token\":\"$TOKEN_A39\"}"
expect_err "tag Admin não pode ser apagada (compat, §39)" "não pode ser apagada"
# Convites: limite de usos, expiração, lista, revogação, regeneração.
act x createInvite "{\"groupId\":\"$GID39\",\"expiresIn\":\"30m\",\"maxUses\":1,\"temporary\":false,\"token\":\"$TOKEN_A39\"}"
INV_USES=$(has "['data']['invite']['code']")
[ -n "$INV_USES" ] && [ "$INV_USES" != "None" ] && ok "convite com limite de 1 uso (§39)" || bad "convite 1 uso" "$OUT"
act x joinByInvite "{\"code\":\"$INV_USES\",\"token\":\"$TOKEN_D39\"}"
expect_eq "D39 entra com o convite de 1 uso (§39)" "['data']['groupId']" "$GID39"
act x joinByInvite "{\"code\":\"$INV_USES\",\"token\":\"$TOKEN_F39\"}"
expect_err "convite esgotado rejeitado (§39)" "esgotado"
act x createInvite "{\"groupId\":\"$GID39\",\"expiresIn\":\"1h\",\"maxUses\":null,\"temporary\":false,\"token\":\"$TOKEN_A39\"}"
INV_EXP=$(has "['data']['invite']['code']")
python3 -c "import sqlite3,time; c=sqlite3.connect('$DB'); c.execute(\"update group_invites set expires_at=? where code=?\", (int(time.time()*1000)-1000, '$INV_EXP')); c.commit()"
act x joinByInvite "{\"code\":\"$INV_EXP\",\"token\":\"$TOKEN_H39\"}"
expect_err "convite expirado rejeitado (§39)" "expirado"
act x createInvite "{\"groupId\":\"$GID39\",\"expiresIn\":\"never\",\"maxUses\":null,\"temporary\":false,\"token\":\"$TOKEN_A39\"}"
INV_KEEP=$(has "['data']['invite']['code']")
act x listInvites "{\"groupId\":\"$GID39\",\"token\":\"$TOKEN_A39\"}"
python3 -c "
import sys,json
inv=json.load(sys.stdin)['data']['invites']
codes={i['code'] for i in inv}
assert '$INV_KEEP' in codes and '$INV_B39' in codes, inv
assert '$INV_USES' not in codes and '$INV_EXP' not in codes, inv
# O código primário aparece UMA vez: como linha importada da tabela
# (legacy false — o createGroup já o registra em group_invites). A
# linha sintética legacy:true só existe quando o primário ainda não
# está na tabela (grupos migrados de antes da 1.0.9 sem o import).
primary=[i for i in inv if i['code']=='$CODE39']
assert len(primary)==1, inv
keep=[i for i in inv if i['code']=='$INV_KEEP'][0]
assert keep['createdByName']=='Usuário A39' and keep['uses']==0 and keep['expiresAt'] is None and keep['maxUses'] is None and keep['temporary'] is False, keep
" <<<"$OUT" && ok "listInvites: ativos + primário, expirado/esgotado fora (§39)" || bad "listInvites" "$OUT"
act x revokeInvite "{\"groupId\":\"$GID39\",\"code\":\"$INV_KEEP\",\"token\":\"$TOKEN_A39\"}"
expect_eq "revogar convite ok (§39)" "['data']['ok']" "True"
act x joinByInvite "{\"code\":\"$INV_KEEP\",\"token\":\"$TOKEN_H39\"}"
expect_err "convite revogado rejeitado (§39)" "inválido"
act x regenerateInvite "{\"groupId\":\"$GID39\",\"token\":\"$TOKEN_A39\"}"
NEWCODE39=$(has "['data']['inviteCode']")
[ -n "$NEWCODE39" ] && [ "$NEWCODE39" != "$CODE39" ] && ok "regenerateInvite gera código novo (§39)" || bad "regenerateInvite" "$NEWCODE39"
act x joinByInvite "{\"code\":\"$CODE39\",\"token\":\"$TOKEN_H39\"}"
expect_err "código antigo não funciona após regenerar (§39)" "inválido"
act x joinByInvite "{\"code\":\"$NEWCODE39\",\"token\":\"$TOKEN_H39\"}"
expect_eq "H39 entra com o código novo (§39)" "['data']['groupId']" "$GID39"
# Membro temporário: entra, sai da voz e some; com cargo, fica.
act x createInvite "{\"groupId\":\"$GID39\",\"expiresIn\":\"never\",\"maxUses\":null,\"temporary\":true,\"token\":\"$TOKEN_A39\"}"
INV_TEMP=$(has "['data']['invite']['code']")
act x joinByInvite "{\"code\":\"$INV_TEMP\",\"token\":\"$TOKEN_E39\"}"
expect_eq "E39 entra por convite temporário (§39)" "['data']['temporary']" "True"
act x getState "{\"token\":\"$TOKEN_A39\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]
e=[m for m in g['members'] if m['userId']=='$UID_E39'][0]
assert e['temporary'] is True, e
" <<<"$OUT" && ok "membro temporário marcado no estado (§39)" || bad "membro temporário no estado" "$OUT"
act x voiceJoin "{\"roomId\":\"$RID39\",\"peerId\":\"peer-e39\",\"displayName\":\"Usuário E39\",\"pawn\":\"🐺\",\"token\":\"$TOKEN_E39\"}"
act x voiceLeave "{\"roomId\":\"$RID39\",\"peerId\":\"peer-e39\",\"token\":\"$TOKEN_E39\"}"
act x getState "{\"token\":\"$TOKEN_A39\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]
assert all(m['userId']!='$UID_E39' for m in g['members']), g['members']
" <<<"$OUT" && ok "temporário só com VIP é expulso ao sair da voz (§39)" || bad "expulsão do temporário" "$OUT"
act x joinByInvite "{\"code\":\"$INV_TEMP\",\"token\":\"$TOKEN_F39\"}"
expect_eq "F39 entra por convite temporário (§39)" "['data']['temporary']" "True"
MID_F39="mem-$UID_F39"
# VIP para todos (1.0.14): o VIP já vem na entrada e NÃO conta como
# "ganhar cargo" para o temporário — quem torna F39 permanente é um
# cargo de verdade (Ajudante), não o VIP.
act x createRole "{\"groupId\":\"$GID39\",\"name\":\"Ajudante\",\"color\":\"#0ea5e9\",\"token\":\"$TOKEN_A39\"}"
ROLE_AJU39=$(has "['data']['roleId']")
[ -n "$ROLE_AJU39" ] && [ "$ROLE_AJU39" != "None" ] && ok "createRole Ajudante (§39)" || bad "createRole Ajudante (§39)" "$OUT"
act x assignRole "{\"groupId\":\"$GID39\",\"memberId\":\"$MID_F39\",\"roleId\":\"$ROLE_AJU39\",\"assign\":true,\"token\":\"$TOKEN_A39\"}"
act x voiceJoin "{\"roomId\":\"$RID39\",\"peerId\":\"peer-f39\",\"displayName\":\"Usuário F39\",\"pawn\":\"🦊\",\"token\":\"$TOKEN_F39\"}"
act x voiceLeave "{\"roomId\":\"$RID39\",\"peerId\":\"peer-f39\",\"token\":\"$TOKEN_F39\"}"
act x getState "{\"token\":\"$TOKEN_A39\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]
f=[m for m in g['members'] if m['userId']=='$UID_F39'][0]
assert '$ROLE_AJU39' in f['roleIds'] and '$VIP39' in f['roleIds'], f
" <<<"$OUT" && ok "temporário COM cargo fica após sair da voz (§39)" || bad "temporário com cargo" "$OUT"
act x joinByInvite "{\"code\":\"$INV_TEMP\",\"token\":\"$TOKEN_G39\"}"
act x voiceJoin "{\"roomId\":\"$RID39\",\"peerId\":\"peer-g39\",\"displayName\":\"Usuário G39\",\"pawn\":\"🐻\",\"token\":\"$TOKEN_G39\"}"
act x moveVoiceUser "{\"token\":\"$TOKEN_A39\",\"groupId\":\"$GID39\",\"targetUserId\":\"$UID_G39\",\"toRoomId\":null}"
expect_eq "admin desconecta G39 da voz (§39)" "['data']['ok']" "True"
act x getState "{\"token\":\"$TOKEN_A39\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]
assert all(m['userId']!='$UID_G39' for m in g['members']), g['members']
" <<<"$OUT" && ok "temporário desconectado pelo admin é expulso (§39)" || bad "expulsão por moveVoiceUser" "$OUT"
# GIF: avatar, ícone do grupo e banner; "sobre mim".
GIF1="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
act x setAvatar "{\"avatarUrl\":\"$GIF1\",\"token\":\"$TOKEN_A39\"}"
act x getState "{\"token\":\"$TOKEN_A39\"}"
expect_eq "avatar GIF aceito (§39)" "['data']['profile']['avatarUrl']" "$GIF1"
act x updateGroup "{\"token\":\"$TOKEN_A39\",\"groupId\":\"$GID39\",\"icon\":\"$GIF1\"}"
act x getState "{\"token\":\"$TOKEN_A39\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]
assert g['icon']=='$GIF1', g['icon']
" <<<"$OUT" && ok "ícone do grupo com GIF aceito (§39)" || bad "ícone GIF do grupo" "$OUT"
act x updateGroup "{\"token\":\"$TOKEN_A39\",\"groupId\":\"$GID39\",\"icon\":\"texto-longo-que-nao-e-emoji-nem-imagem\"}"
expect_err "ícone inválido rejeitado (§39)" "Ícone inválido"
act x setProfileBanner "{\"bannerUrl\":\"$GIF1\",\"token\":\"$TOKEN_A39\"}"
act x getState "{\"token\":\"$TOKEN_A39\"}"
expect_eq "banner GIF aceito (§39)" "['data']['profile']['bannerUrl']" "$GIF1"
act x setProfileBanner "{\"bannerUrl\":\"\",\"token\":\"$TOKEN_A39\"}"
act x getState "{\"token\":\"$TOKEN_A39\"}"
expect_eq "banner limpo (§39)" "['data']['profile']['bannerUrl']" "None"
act x setProfileAbout '{"about":"Olá, eu sou o A39!","token":"'$TOKEN_A39'"}'
act x getState "{\"token\":\"$TOKEN_A39\"}"
expect_eq "sobre mim salvo (§39)" "['data']['profile']['about']" "Olá, eu sou o A39!"
act x setProfileAbout '{"about":"","token":"'$TOKEN_A39'"}'
act x getState "{\"token\":\"$TOKEN_A39\"}"
expect_eq "sobre mim limpo (§39)" "['data']['profile']['about']" "None"
# Admin invisível (só quando o servidor subiu com FINFO_ADMIN_USER_ID
# apontando para o username da conta admin desta seção; sem ele, os
# checks viram "pulado" e a contagem total não muda).
ADMIN39_USER="${FINFO_ADMIN_USER_ID:-}"
ADMIN39_OK=0
if [ -n "$ADMIN39_USER" ] && [[ "$ADMIN39_USER" =~ ^[a-zA-Z0-9_.-]{3,20}$ ]]; then
  act x registerAccount "{\"displayName\":\"Admin 39\",\"username\":\"$ADMIN39_USER\",\"email\":\"admin39@teste.com\",\"password\":\"senha123\",\"dateOfBirth\":631152000000,\"acceptedPrivacy\":true,\"acceptedTerms\":true}"
  TOKEN_C39=$(has "['data']['token']")
  if [ -n "$TOKEN_C39" ] && [ "$TOKEN_C39" != "None" ]; then ADMIN39_OK=1; else bad "admin39 registrado (§39)" "$OUT"; fi
fi
if [ "$ADMIN39_OK" = "1" ]; then
  UID_C39=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='$ADMIN39_USER'\").fetchone()[0])")
  act x getState "{\"token\":\"$TOKEN_C39\"}"
  python3 -c "
import sys,json
gs=json.load(sys.stdin)['data']['groups']
g=[x for x in gs if x['id']=='$GID39'][0]
assert g['ghostView'] is True, g
assert all(m['userId']!='$UID_C39' for m in g['members']), g['members']
" <<<"$OUT" && ok "admin vê o grupo sem ser membro (ghostView, §39)" || bad "admin ghostView" "$OUT"
  act x listMessages "{\"roomId\":\"$RID39\",\"limit\":10,\"token\":\"$TOKEN_C39\"}"
  expect_eq "admin lê mensagens do grupo alheio (§39)" "['data']['messages'].__len__()" "1"
  act x sendMessage "{\"groupId\":\"$GID39\",\"roomId\":\"$RID39\",\"text\":\"fantasma\",\"token\":\"$TOKEN_C39\"}"
  expect_err "admin fantasma não escreve (§39)" "não é membro"
  act x voiceJoin "{\"roomId\":\"$RID39\",\"peerId\":\"peer-c39\",\"displayName\":\"Admin 39\",\"pawn\":\"👻\",\"token\":\"$TOKEN_C39\"}"
  expect_err "admin fantasma não entra na voz (§39)" "não é membro"
  act x joinByInvite "{\"code\":\"$NEWCODE39\",\"token\":\"$TOKEN_C39\"}"
  expect_eq "admin entra pelo convite (§39)" "['data']['groupId']" "$GID39"
  act x getState "{\"token\":\"$TOKEN_A39\"}"
  python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]
assert all(m['userId']!='$UID_C39' for m in g['members']), g['members']
" <<<"$OUT" && ok "admin membro invisível não aparece na lista (§39)" || bad "admin invisível na lista" "$OUT"
  act x getState "{\"token\":\"$TOKEN_A39\"}"
  MEMBERS_A39=$(python3 -c "import sys,json; print(len([x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]['members']))" <<<"$OUT" 2>/dev/null)
  act x resolveInvite "{\"code\":\"$NEWCODE39\"}"
  expect_eq "resolveInvite não conta o admin invisível (§39)" "['data']['group']['memberCount']" "$MEMBERS_A39"
  act x getState "{\"token\":\"$TOKEN_C39\"}"
  python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID39'][0]
assert g['ghostView'] is False, g
" <<<"$OUT" && ok "admin membro invisível: ghostView false (§39)" || bad "ghostView do membro invisível" "$OUT"
  act x createGroup '{"name":"Grupo do Admin","icon":"👑","tier":"standard","token":"'$TOKEN_C39'"}'
  GID_C39=$(has "['data']['groupId']")
  act x getState "{\"token\":\"$TOKEN_C39\"}"
  python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID_C39'][0]
assert g['ghostView'] is False, g
assert any(m['userId']=='$UID_C39' for m in g['members']), g['members']
" <<<"$OUT" && ok "no próprio grupo, o admin aparece normalmente (§39)" || bad "admin no próprio grupo" "$OUT"
  act x getState "{\"token\":\"$TOKEN_A39\"}"
  python3 -c "
import sys,json
gs=json.load(sys.stdin)['data']['groups']
assert all(g['id']!='$GID_C39' for g in gs), [g['id'] for g in gs]
" <<<"$OUT" && ok "grupo do admin não vaza para outros membros (§39)" || bad "grupo do admin vazou" "$OUT"
else
  ok "admin invisível: pulado (sem FINFO_ADMIN_USER_ID válido, §39) [1/10]"
  ok "admin invisível: pulado (sem FINFO_ADMIN_USER_ID válido, §39) [2/10]"
  ok "admin invisível: pulado (sem FINFO_ADMIN_USER_ID válido, §39) [3/10]"
  ok "admin invisível: pulado (sem FINFO_ADMIN_USER_ID válido, §39) [4/10]"
  ok "admin invisível: pulado (sem FINFO_ADMIN_USER_ID válido, §39) [5/10]"
  ok "admin invisível: pulado (sem FINFO_ADMIN_USER_ID válido, §39) [6/10]"
  ok "admin invisível: pulado (sem FINFO_ADMIN_USER_ID válido, §39) [7/10]"
  ok "admin invisível: pulado (sem FINFO_ADMIN_USER_ID válido, §39) [8/10]"
  ok "admin invisível: pulado (sem FINFO_ADMIN_USER_ID válido, §39) [9/10]"
  ok "admin invisível: pulado (sem FINFO_ADMIN_USER_ID válido, §39) [10/10]"
fi

# 40. Banner/"sobre mim" POR USUÁRIO + Loja de Banners (buyBanner /
# ownedBanners) — 1.0.9, migração 0022; 1.0.14: banners grátis para
# todos (posse virtual dos 85), sem débito de Coins mesmo com
# COINS_PAUSED=true. Setup: A40 cria o grupo, B40 entra pelo código
# legado. Os testes cobrem pegar grátis, equipar sem comprar,
# isolamento por usuário (bannerUrl/about) e URL direta livre.
act x registerAccount '{"displayName":"Usuário A40","username":"usuario_a40","email":"a40@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_A40=$(has "['data']['token']")
[ -n "$TOKEN_A40" ] && [ "$TOKEN_A40" != "None" ] && ok "A40 registrado (§40)" || bad "A40 registrado (§40)" "$OUT"
act x registerAccount '{"displayName":"Usuário B40","username":"usuario_b40","email":"b40@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_B40=$(has "['data']['token']")
[ -n "$TOKEN_B40" ] && [ "$TOKEN_B40" != "None" ] && ok "B40 registrado (§40)" || bad "B40 registrado (§40)" "$OUT"
UID_A40=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_a40'\").fetchone()[0])")
UID_B40=$(python3 -c "import sqlite3; print(sqlite3.connect('$DB').execute(\"select id from users where username='usuario_b40'\").fetchone()[0])")
act x createGroup '{"name":"Grupo 40","icon":"🧪","tier":"standard","token":"'$TOKEN_A40'"}'
GID40=$(has "['data']['groupId']"); CODE40=$(has "['data']['inviteCode']")
[ -n "$GID40" ] && ok "grupo §40 criado" || bad "grupo §40" "$OUT"
act x joinByInvite "{\"code\":\"$CODE40\",\"token\":\"$TOKEN_B40\"}"
expect_eq "B40 entra no grupo §40 pelo código legado" "['data']['groupId']" "$GID40"
# buyBanner com Coins pausados (1.0.14): GRÁTIS para todos — aceito,
# sem debitar Coins (o saldo global vem do getState antes/depois).
act x getState "{\"token\":\"$TOKEN_A40\"}"
COINS_A40_BEFORE=$(has "['data']['profile']['coins']")
act x buyBanner "{\"bannerId\":\"dragonball-1\",\"token\":\"$TOKEN_A40\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']['profile']
assert 'dragonball-1' in d['ownedBanners'], d
assert d['coins']==$COINS_A40_BEFORE, d
" <<<"$OUT" && ok "buyBanner grátis para usuário comum, sem debitar Coins (§40)" || bad "buyBanner grátis do usuário comum (§40)" "$OUT"
# Idempotente: pegar de novo o mesmo banner não dá erro.
act x buyBanner "{\"bannerId\":\"dragonball-1\",\"token\":\"$TOKEN_A40\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)
assert 'error' not in d, d
" <<<"$OUT" && ok "buyBanner idempotente para usuário comum (§40)" || bad "buyBanner idempotente (§40)" "$OUT"
# buyBanner com formato inválido: rejeitado (validação de formato).
act x buyBanner "{\"bannerId\":\"banner_invalido\",\"token\":\"$TOKEN_A40\"}"
expect_err "buyBanner com formato inválido rejeitado (§40)" "Banner inválido"
# Equipar banner do catálogo SEM ter "comprado": aceito (posse virtual
# para todos desde a 1.0.14).
act x setProfileBanner "{\"bannerUrl\":\"banner:valorant-2\",\"token\":\"$TOKEN_A40\"}"
act x getState "{\"token\":\"$TOKEN_A40\"}"
expect_eq "equipar banner do catálogo sem comprar aceito (§40)" "['data']['profile']['bannerUrl']" "banner:valorant-2"
act x setProfileBanner "{\"bannerUrl\":\"banner:dragonball-1\",\"token\":\"$TOKEN_A40\"}"
act x getState "{\"token\":\"$TOKEN_A40\"}"
expect_eq "equipar banner com posse aceito (§40)" "['data']['profile']['bannerUrl']" "banner:dragonball-1"
python3 -c "
import sys,json
p=json.load(sys.stdin)['data']['profile']
assert 'dragonball-1' in p['ownedBanners'], p
" <<<"$OUT" && ok "ownedBanners no estado contém dragonball-1 (§40)" || bad "ownedBanners no estado (§40)" "$OUT"
# Banner do membro aparece no loadState do OUTRO usuário.
act x getState "{\"token\":\"$TOKEN_B40\"}"
python3 -c "
import sys,json
g=[x for x in json.load(sys.stdin)['data']['groups'] if x['id']=='$GID40'][0]
m=[m for m in g['members'] if m['userId']=='$UID_A40'][0]
assert m['bannerUrl']=='banner:dragonball-1', m
" <<<"$OUT" && ok "bannerUrl do membro A40 visível no loadState de B40 (§40)" || bad "bannerUrl por membro (§40)" "$OUT"
# "Sobre mim" por usuário: cada um salva o seu.
act x setProfileAbout '{"about":"Sou o A40!","token":"'$TOKEN_A40'"}'
act x getState "{\"token\":\"$TOKEN_A40\"}"
expect_eq "sobre mim A40 salvo (§40)" "['data']['profile']['about']" "Sou o A40!"
act x setProfileAbout '{"about":"Sou o B40!","token":"'$TOKEN_B40'"}'
act x getState "{\"token\":\"$TOKEN_B40\"}"
expect_eq "sobre mim B40 salvo (§40)" "['data']['profile']['about']" "Sou o B40!"
# Isolamento: A equipa dragonball-1, B equipa lol-1 — cada um vê o seu
# no próprio perfil e o do outro na lista de membros; o "sobre mim" de
# A não muda quando B salva o dele. (Desde a 1.0.14 os 85 banners são
# de todos no estado — o isolamento que vale é o banner equipado e o
# "sobre mim", não a lista de posse.)
act x setProfileBanner "{\"bannerUrl\":\"banner:lol-1\",\"token\":\"$TOKEN_B40\"}"
act x getState "{\"token\":\"$TOKEN_B40\"}"
expect_eq "B40 equipa lol-1 (§40)" "['data']['profile']['bannerUrl']" "banner:lol-1"
act x getState "{\"token\":\"$TOKEN_A40\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
assert d['profile']['bannerUrl']=='banner:dragonball-1', d['profile']
assert d['profile']['about']=='Sou o A40!', d['profile']
assert len(d['profile']['ownedBanners'])==85, d['profile']
g=[x for x in d['groups'] if x['id']=='$GID40'][0]
mb=[m for m in g['members'] if m['userId']=='$UID_B40'][0]
assert mb['bannerUrl']=='banner:lol-1', mb
" <<<"$OUT" && ok "banner por usuário isolado (§40)" || bad "isolamento de banner (§40)" "$OUT"
# URL direta continua livre (sem posse): GIF equipa sem owned_banners.
act x setProfileBanner "{\"bannerUrl\":\"$GIF1\",\"token\":\"$TOKEN_B40\"}"
act x getState "{\"token\":\"$TOKEN_B40\"}"
expect_eq "banner por URL direta continua livre (§40)" "['data']['profile']['bannerUrl']" "$GIF1"
# A linha global profile NÃO foi escrita (legado intacto, sem uso).
python3 -c "
import sqlite3
row=sqlite3.connect('$DB').execute('select banner_url, about from profile where id=1').fetchone()
assert row[0] is None and row[1] is None, row
" && ok "linha global profile intacta (banner/about NULL, §40)" || bad "linha global profile foi escrita (§40)" ""

# 41. Banners liberados para o admin do app (1.0.11) — e para TODOS
# desde a 1.0.14: o servidor sob teste precisa subir com
# FINFO_ADMIN_USER_ID=admin (mesmo resolvedor do ghostView,
# isAppAdmin). A conta "admin" é criada aqui; sem ela, appAdminUserId
# devolve null e nada disto vale.
act x registerAccount '{"displayName":"Admin FinFo","username":"admin","email":"admin@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_ADMIN=$(has "['data']['token']")
[ -n "$TOKEN_ADMIN" ] && [ "$TOKEN_ADMIN" != "None" ] && ok "admin registrado (§41)" || bad "admin registrado (§41)" "$OUT"
# Estado do admin: bannersFree true e os 85 banners como seus.
act x getState "{\"token\":\"$TOKEN_ADMIN\"}"
expect_eq "bannersFree true para o admin (§41)" "['data']['bannersFree']" "True"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
assert len(d['profile']['ownedBanners'])==85, len(d['profile']['ownedBanners'])
" <<<"$OUT" && ok "admin tem os 85 banners no estado (§41)" || bad "85 banners do admin (§41)" "$OUT"
# Usuário comum (1.0.14): bannersFree true e os 85 banners como seus.
act x getState "{\"token\":\"$TOKEN_A40\"}"
expect_eq "bannersFree true para usuário comum (§41)" "['data']['bannersFree']" "True"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
assert len(d['profile']['ownedBanners'])==85, len(d['profile']['ownedBanners'])
" <<<"$OUT" && ok "usuário comum tem os 85 banners no estado (§41)" || bad "85 banners do usuário comum (§41)" "$OUT"
# buyBanner do admin com COINS_PAUSED=true: funciona, sem debitar Coins
# (o saldo global vem de seções anteriores — compara antes/depois).
act x getState "{\"token\":\"$TOKEN_ADMIN\"}"
COINS_BEFORE=$(has "['data']['profile']['coins']")
act x buyBanner "{\"bannerId\":\"dragonball-1\",\"token\":\"$TOKEN_ADMIN\"}"
expect_eq "buyBanner do admin aceito com Coins pausados (§41)" "['data']['state']['profile']['coins']" "$COINS_BEFORE"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']['profile']
assert 'dragonball-1' in d['ownedBanners'], d
" <<<"$OUT" && ok "buyBanner do admin registra a posse (§41)" || bad "posse do buyBanner do admin (§41)" "$OUT"
# Idempotente: comprar de novo o mesmo banner não dá erro.
act x buyBanner "{\"bannerId\":\"dragonball-1\",\"token\":\"$TOKEN_ADMIN\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)
assert 'error' not in d, d
" <<<"$OUT" && ok "buyBanner do admin idempotente (§41)" || bad "buyBanner do admin idempotente (§41)" "$OUT"
# Equipar banner que o admin nunca "comprou": a posse virtual vale.
act x setProfileBanner "{\"bannerUrl\":\"banner:valorant-3\",\"token\":\"$TOKEN_ADMIN\"}"
act x getState "{\"token\":\"$TOKEN_ADMIN\"}"
expect_eq "admin equipa qualquer banner sem comprar (§41)" "['data']['profile']['bannerUrl']" "banner:valorant-3"
# Formato inválido continua rejeitado até para o admin.
act x buyBanner "{\"bannerId\":\"banner_invalido\",\"token\":\"$TOKEN_ADMIN\"}"
expect_err "buyBanner do admin com formato inválido rejeitado (§41)" "Banner inválido"
# Usuário comum (1.0.14): buyBanner grátis, sem debitar Coins.
act x getState "{\"token\":\"$TOKEN_A40\"}"
COINS_A40_41=$(has "['data']['profile']['coins']")
act x buyBanner "{\"bannerId\":\"valorant-1\",\"token\":\"$TOKEN_A40\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']['profile']
assert 'valorant-1' in d['ownedBanners'], d
assert d['coins']==$COINS_A40_41, d
" <<<"$OUT" && ok "buyBanner grátis para usuário comum (§41)" || bad "buyBanner grátis do usuário comum (§41)" "$OUT"

# 42. Sessões de compartilhamento sem voz + vídeo na voz (1.0.12).
act x registerAccount '{"displayName":"Dona42","username":"dona42","email":"dona42@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_C42=$(has "['data']['token']")
act x registerAccount '{"displayName":"Membro42","username":"membro42","email":"membro42@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_D42=$(has "['data']['token']")
act x registerAccount '{"displayName":"Fora42","username":"fora42","email":"fora42@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_E42=$(has "['data']['token']")
[ -n "$TOKEN_C42" ] && [ -n "$TOKEN_D42" ] && [ -n "$TOKEN_E42" ] && ok "contas §42 criadas" || bad "contas §42" "$OUT"
act x createGroup '{"name":"Grupo 42","icon":"🎙️","tier":"standard","token":"'$TOKEN_C42'"}'
GID42=$(has "['data']['groupId']"); CODE42=$(has "['data']['inviteCode']")
[ -n "$GID42" ] && ok "grupo §42 criado ($CODE42)" || bad "grupo §42" "$OUT"
act x getState '{"token":"'$TOKEN_C42'"}'
RID42=$(python3 -c "import sys,json; d=json.load(sys.stdin)['data']; print([g for g in d['groups'] if g['id']=='$GID42'][0]['rooms'][0]['id'])" <<<"$OUT")
[ -n "$RID42" ] && ok "sala §42 localizada" || bad "sala §42" "$OUT"
# 12a: a mensagem de sistema de criação do grupo NÃO traz o código do
# convite (o código regenerado deixava a mensagem com o código antigo).
act x listMessages "{\"roomId\":\"$RID42\",\"limit\":200,\"token\":\"$TOKEN_C42\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['messages']
assert len(d) >= 1, d
assert not any('$CODE42' in (m.get('text') or '') for m in d), d
assert 'FNF-' not in (d[0].get('text') or ''), d[0]
" <<<"$OUT" && ok "mensagem de criação sem código de convite (§42/12a)" || bad "mensagem de criação traz código (§42/12a)" "$OUT"
# D42 entra no grupo pelo convite.
act x joinByInvite "{\"code\":\"$CODE42\",\"token\":\"$TOKEN_D42\"}"
expect_eq "D42 entra no grupo §42" "['data']['groupId']" "$GID42"
# startShareSession do dono (sem voz) é aceito e devolve a sessão.
act x startShareSession "{\"roomId\":\"$RID42\",\"peerId\":\"peer-c42\",\"kind\":\"screen\",\"displayName\":\"Dona42\",\"token\":\"$TOKEN_C42\"}"
SID42=$(has "['data']['sessionId']")
[ -n "$SID42" ] && [ "$SID42" != "None" ] && ok "startShareSession aceito sem voz (§42)" || bad "startShareSession (§42)" "$OUT"
act x roomShareSessions "{\"roomId\":\"$RID42\",\"token\":\"$TOKEN_D42\"}"
expect_eq "roomShareSessions lista 1 sessão (§42)" "['data']['sessions'].__len__()" "1"
expect_eq "sessão é de tela, do dono (§42)" "['data']['sessions'][0]['kind']" "screen"
# Heartbeat do dono mantém a sessão; de terceiro não renova nem vaza.
act x shareHeartbeat "{\"sessionId\":\"$SID42\",\"token\":\"$TOKEN_C42\"}"
expect_eq "shareHeartbeat do dono ativo (§42)" "['data']['active']" "True"
act x shareHeartbeat "{\"sessionId\":\"$SID42\",\"token\":\"$TOKEN_D42\"}"
expect_eq "shareHeartbeat de terceiro inativo (§42)" "['data']['active']" "False"
# Encerrar por terceiro é rejeitado; por não-membro, nem criar pode.
act x endShareSession "{\"sessionId\":\"$SID42\",\"token\":\"$TOKEN_D42\"}"
expect_err "endShareSession de terceiro rejeitado (§42)" "Só o dono"
act x startShareSession "{\"roomId\":\"$RID42\",\"peerId\":\"peer-e42\",\"kind\":\"screen\",\"displayName\":\"Fora42\",\"token\":\"$TOKEN_E42\"}"
expect_err "startShareSession de não-membro rejeitado (§42)" "não é membro"
# /livekit/token reflete a configuração: sem SFU, 503 sem vazar token de
# publicação; com SFU (o servidor de teste roda com LiveKit dummy para
# a §46), devolve o token para a sala finfo-tela-<roomId> com a
# identidade do peer. (Antes da §46 o servidor de teste nunca tinha
# LiveKit e o check só cobria o caso sem SFU.)
OUT=$(curl -s -X POST "$BASE/livekit/token" -H 'content-type: application/json' -d "{\"token\":\"$TOKEN_C42\",\"roomId\":\"$RID42\",\"peerId\":\"peer-c42\",\"publish\":true}")
LK_CFG=$(curl -s "$BASE/health" | python3 -c "import sys,json; print(json.load(sys.stdin).get('liveKitConfigured'))")
python3 -c "
import sys,json
d=json.load(sys.stdin)
cfg = '''$LK_CFG''' == 'True'
if cfg:
    assert d.get('room') == 'finfo-tela-$RID42', d
    assert d.get('identity') == 'peer-c42', d
    assert d.get('token'), d
else:
    assert 'error' in d, d
" <<<"$OUT" && ok "/livekit/token reflete a configuração (§42)" || bad "/livekit/token (§42)" "$OUT"
# Vídeo na voz: D42 entra na voz, heartbeat com video:true, e o flag
# aparece em voiceParticipants (o que a grade da view de voz lê).
act x voiceJoin "{\"roomId\":\"$RID42\",\"peerId\":\"peer-d42\",\"displayName\":\"Membro42\",\"pawn\":\"👤\",\"token\":\"$TOKEN_D42\"}"
expect_eq "D42 entra na voz §42" "['data']['present']" "True"
act x voiceHeartbeat "{\"roomId\":\"$RID42\",\"peerId\":\"peer-d42\",\"muted\":false,\"sharing\":false,\"video\":true,\"token\":\"$TOKEN_D42\"}"
expect_eq "voiceHeartbeat com video aceito (§42)" "['data']['present']" "True"
act x voiceParticipants "{\"roomId\":\"$RID42\",\"token\":\"$TOKEN_C42\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['participants']
hit=[p for p in d if p['peerId']=='peer-d42']
assert len(hit)==1 and hit[0]['video'] is True, d
" <<<"$OUT" && ok "video:true visível em voiceParticipants (§42)" || bad "video em voiceParticipants (§42)" "$OUT"
# Encerrar a sessão pelo dono limpa a lista.
# 43. FinFo 1.0.13: ID estável do usuário, voz independente da sala de
# texto (lado servidor) e bypass do admin do app.
# 43a. ID estável: o `id` da conta (`usr-<ms>-<hex>`) nasce no cadastro e
# nunca muda — é o que o FINFO_ADMIN_USER_ID casa (o nome de usuário
# pode mudar/confundir; e-mail NÃO casa).
act x registerAccount '{"displayName":"Usuário A43","username":"usuario_a43","email":"a43@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_A43=$(has "['data']['token']")
UID_A43=$(has "['data']['account']['id']")
case "$UID_A43" in usr-*) ok "id estável da conta nasce com prefixo usr- (§43a)";; *) bad "id estável da conta (§43a)" "$OUT";; esac
act x loginAccount '{"identifier":"usuario_a43","password":"senha123"}'
expect_eq "login devolve o MESMO id estável (§43a)" "['data']['account']['id']" "$UID_A43"
# O id também aparece no estado como userId da linha de membro (o
# getState não devolve `account` — verificado no §43b, após o grupo).
# 43b. Voz independente da sala de texto (servidor): entrar na voz da
# sala A e escrever na sala B não tira ninguém da voz da sala A — a
# sessão de voz é por sala de VOZ, não pela sala de texto selecionada
# (o desacoplamento no cliente é validado no smoke Electron).
act x createGroup '{"name":"Grupo 43","icon":"🧪","tier":"standard","token":"'$TOKEN_A43'"}'
GID43=$(has "['data']['groupId']")
[ -n "$GID43" ] && ok "grupo §43 criado" || bad "grupo §43" "$OUT"
act x getState "{\"token\":\"$TOKEN_A43\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
m=[m for m in g['members'] if m['userId']=='$UID_A43'][0]
assert m['id'].startswith('mem-'), m
assert m['userId']=='$UID_A43', m
" <<<"$OUT" && ok "getState devolve o mesmo id estável da conta na linha de membro (§43a)" || bad "id estável no getState (§43a)" "$OUT"
RID43A=$(has "['data']['groups'][0]['rooms'][0]['id']")
act x saveRoom "{\"groupId\":\"$GID43\",\"roomId\":null,\"name\":\"Sala B\",\"restricted\":false,\"allowedTagIds\":[],\"token\":\"$TOKEN_A43\"}"
RID43B=$(has "['data']['roomId']")
[ -n "$RID43B" ] && [ "$RID43B" != "None" ] && ok "segunda sala §43 criada" || bad "segunda sala §43" "$OUT"
act x voiceJoin "{\"roomId\":\"$RID43A\",\"peerId\":\"peer-a43\",\"displayName\":\"Usuário A43\",\"pawn\":\"👤\",\"token\":\"$TOKEN_A43\"}"
expect_eq "A43 entra na voz da sala A (§43b)" "['data']['present']" "True"
act x sendMessage "{\"groupId\":\"$GID43\",\"roomId\":\"$RID43B\",\"text\":\"mensagem na sala B enquanto estou na voz da sala A\",\"token\":\"$TOKEN_A43\"}"
MID43=$(has "['data']['message']['id']")
[ -n "$MID43" ] && [ "$MID43" != "None" ] && ok "A43 escreve na sala de texto B (§43b)" || bad "A43 escreve na sala B (§43b)" "$OUT"
act x voiceHeartbeat "{\"roomId\":\"$RID43A\",\"peerId\":\"peer-a43\",\"muted\":false,\"sharing\":false,\"token\":\"$TOKEN_A43\"}"
expect_eq "heartbeat na voz da sala A após escrever em B (§43b)" "['data']['present']" "True"
act x voiceParticipants "{\"roomId\":\"$RID43A\",\"token\":\"$TOKEN_A43\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['participants']
hit=[p for p in d if p['peerId']=='peer-a43']
assert len(hit)==1, d
" <<<"$OUT" && ok "voz da sala A intacta após escrever na sala B (§43b)" || bad "voz da sala A após escrever em B (§43b)" "$OUT"
act x voiceParticipants "{\"roomId\":\"$RID43B\",\"token\":\"$TOKEN_A43\"}"
expect_eq "sala B não tem ninguém na voz (§43b)" "['data']['participants'].__len__()" "0"
act x voiceLeave "{\"roomId\":\"$RID43A\",\"peerId\":\"peer-a43\",\"token\":\"$TOKEN_A43\"}"
# 43c. Admin do app por nome de usuário + bypass fantasma + bannersFree.
# O servidor precisa subir com FINFO_ADMIN_USER_ID=admin (a conta de
# teste é a mesma da §41 — criada lá; aqui só reloga). Sem a variável,
# a seção é pulada sem falhar (o valor por id é verificado à parte,
# com restart).
act x loginAccount '{"identifier":"admin","password":"senha123"}'
TOKEN_ADM=$(has "['data']['token']")
act x getState "{\"token\":\"$TOKEN_ADM\"}"
if [ "$(has "['data']['isAppAdmin']")" = "True" ]; then
  expect_eq "admin por nome de usuário reconhecido: isAppAdmin (§43c)" "['data']['isAppAdmin']" "True"
  expect_eq "bannersFree true para o admin (§43c)" "['data']['bannersFree']" "True"
  python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['profile']
assert len(d['ownedBanners'])==85, len(d['ownedBanners'])
" <<<"$OUT" && ok "admin tem os 85 banners como seus (§43c)" || bad "85 banners do admin (§43c)" "$OUT"
  act x getState "{\"token\":\"$TOKEN_ADM\"}"
  COINS_ADM_BEFORE=$(has "['data']['profile']['coins']")
  act x buyBanner "{\"bannerId\":\"dragonball-1\",\"token\":\"$TOKEN_ADM\"}"
  python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']['profile']
assert 'dragonball-1' in d['ownedBanners'], d
assert d['coins']==$COINS_ADM_BEFORE, d
" <<<"$OUT" && ok "buyBanner grátis para o admin mesmo com Coins pausados (§43c)" || bad "buyBanner grátis do admin (§43c)" "$OUT"
  act x setProfileBanner "{\"bannerUrl\":\"banner:dragonball-1\",\"token\":\"$TOKEN_ADM\"}"
  expect_eq "admin equipa banner do catálogo sem comprar (§43c)" "['data']['state']['profile']['bannerUrl']" "banner:dragonball-1"
  # Bypass fantasma: B43 cria um grupo onde o admin NÃO é membro; o
  # admin cria cargo/sala/convite, concede editTags e exclui o grupo.
  act x registerAccount '{"displayName":"Usuário B43","username":"usuario_b43","email":"b43@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
  TOKEN_B43=$(has "['data']['token']")
  UID_B43=$(has "['data']['account']['id']")
  act x registerAccount '{"displayName":"Usuário C43","username":"usuario_c43","email":"c43@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
  TOKEN_C43=$(has "['data']['token']")
  act x createGroup '{"name":"Grupo B43","icon":"🧪","tier":"standard","token":"'$TOKEN_B43'"}'
  GIDB43=$(has "['data']['groupId']")
  [ -n "$GIDB43" ] && ok "grupo de B43 criado (§43c)" || bad "grupo de B43 (§43c)" "$OUT"
  act x getState "{\"token\":\"$TOKEN_B43\"}"
  MID_B43=$(python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
g=[x for x in d['groups'] if x['id']=='$GIDB43'][0]
m=[m for m in g['members'] if m['userId']=='$UID_B43'][0]
print(m['id'])
" <<<"$OUT")
  act x createRole "{\"groupId\":\"$GIDB43\",\"name\":\"Mod\",\"color\":\"#22c55e\",\"hoist\":true,\"permissions\":{\"createInvite\":true},\"token\":\"$TOKEN_ADM\"}"
  ROLE_ADM43=$(has "['data']['roleId']")
  [ -n "$ROLE_ADM43" ] && [ "$ROLE_ADM43" != "None" ] && ok "admin fantasma cria cargo manageRoles (§43c)" || bad "admin fantasma cria cargo (§43c)" "$OUT"
  act x saveRoom "{\"groupId\":\"$GIDB43\",\"roomId\":null,\"name\":\"Sala Admin\",\"restricted\":false,\"allowedTagIds\":[],\"token\":\"$TOKEN_ADM\"}"
  RID_ADM43=$(has "['data']['roomId']")
  [ -n "$RID_ADM43" ] && [ "$RID_ADM43" != "None" ] && ok "admin fantasma cria sala manageChannels (§43c)" || bad "admin fantasma cria sala (§43c)" "$OUT"
  act x createInvite "{\"groupId\":\"$GIDB43\",\"expiresIn\":\"1h\",\"maxUses\":null,\"temporary\":false,\"token\":\"$TOKEN_ADM\"}"
  [ "$(has "['data']['invite']['code']")" != "None" ] && ok "admin fantasma cria convite createInvite (§43c)" || bad "admin fantasma cria convite (§43c)" "$OUT"
  act x setTagPermission "{\"groupId\":\"$GIDB43\",\"memberId\":\"$MID_B43\",\"canEditTags\":true,\"token\":\"$TOKEN_ADM\"}"
  python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']
g=[x for x in d['groups'] if x['id']=='$GIDB43'][0]
m=[m for m in g['members'] if m['userId']=='$UID_B43'][0]
assert m['canEditTags'] is True, m
" <<<"$OUT" && ok "admin fantasma concede editTags (§43c)" || bad "admin fantasma concede editTags (§43c)" "$OUT"
  act x createRole "{\"groupId\":\"$GIDB43\",\"name\":\"Mod2\",\"color\":\"#22c55e\",\"token\":\"$TOKEN_C43\"}"
  expect_err "não-membro comum NÃO cria cargo (§43c)" "não é membro"
  act x deleteGroup "{\"groupId\":\"$GIDB43\",\"token\":\"$TOKEN_ADM\"}"
  python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']
assert all(x['id']!='$GIDB43' for x in d['groups']), [x['id'] for x in d['groups']]
" <<<"$OUT" && ok "admin fantasma exclui o grupo manageGroup (§43c)" || bad "admin fantasma exclui o grupo (§43c)" "$OUT"
else
  echo "SKIP §43c: servidor sem FINFO_ADMIN_USER_ID=admin (isAppAdmin false para admin)"
fi

# 44. Gestão de cargos via API (1.0.13, itens 7–8): criar e atribuir
# com e sem permissão; o cargo Admin só pelo admin; renomear/apagar
# e reordenar. Usa o Grupo 43 (§43b, dono A43) e três contas novas:
# D44 vira gerente (manageRoles), E44 é membro comum, F44 não é membro.
act x registerAccount '{"displayName":"Usuário D44","username":"usuario_d44","email":"d44@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_D44=$(has "['data']['token']")
UID_D44=$(has "['data']['account']['id']")
act x registerAccount '{"displayName":"Usuário E44","username":"usuario_e44","email":"e44@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_E44=$(has "['data']['token']")
UID_E44=$(has "['data']['account']['id']")
act x registerAccount '{"displayName":"Usuário F44","username":"usuario_f44","email":"f44@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_F44=$(has "['data']['token']")
# Convite do Grupo 43 (código principal) para D44 e E44 entrarem.
act x getState "{\"token\":\"$TOKEN_A43\"}"
CODE44=$(python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
print(g['inviteCode'])
" <<<"$OUT")
act x joinByInvite "{\"code\":\"$CODE44\",\"token\":\"$TOKEN_D44\"}"
expect_eq "D44 entra no Grupo 43 (§44)" "['data']['groupId']" "$GID43"
act x joinByInvite "{\"code\":\"$CODE44\",\"token\":\"$TOKEN_E44\"}"
expect_eq "E44 entra no Grupo 43 (§44)" "['data']['groupId']" "$GID43"
# Ids de membro de A43/D44/E44 no Grupo 43 + id do cargo Admin.
act x getState "{\"token\":\"$TOKEN_A43\"}"
MID_A44=$(python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
m=[m for m in g['members'] if m['userId']=='$UID_A43'][0]
print(m['id'])
" <<<"$OUT")
MID_D44=$(python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
m=[m for m in g['members'] if m['userId']=='$UID_D44'][0]
print(m['id'])
" <<<"$OUT")
MID_E44=$(python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
m=[m for m in g['members'] if m['userId']=='$UID_E44'][0]
print(m['id'])
" <<<"$OUT")
ROLE_ADMIN44=$(python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
r=[r for r in g['roles'] if r['name']=='Admin'][0]
print(r['id'])
" <<<"$OUT")
# Admin do grupo cria dois cargos: Moderador (só convite) e Gerente
# (manageRoles, para dar a permissão a D44).
act x createRole "{\"groupId\":\"$GID43\",\"name\":\"Moderador\",\"color\":\"#22c55e\",\"hoist\":true,\"permissions\":{\"createInvite\":true},\"token\":\"$TOKEN_A43\"}"
ROLE_MOD44=$(has "['data']['roleId']")
[ -n "$ROLE_MOD44" ] && [ "$ROLE_MOD44" != "None" ] && ok "admin cria cargo Moderador (§44)" || bad "criar cargo Moderador (§44)" "$OUT"
act x createRole "{\"groupId\":\"$GID43\",\"name\":\"Gerente\",\"color\":\"#3b82f6\",\"hoist\":false,\"permissions\":{\"manageRoles\":true},\"token\":\"$TOKEN_A43\"}"
ROLE_MGR44=$(has "['data']['roleId']")
[ -n "$ROLE_MGR44" ] && [ "$ROLE_MGR44" != "None" ] && ok "admin cria cargo Gerente com manageRoles (§44)" || bad "criar cargo Gerente (§44)" "$OUT"
# Não-membro não cria cargo; membro comum também não.
act x createRole "{\"groupId\":\"$GID43\",\"name\":\"Intruso\",\"color\":\"#ef4444\",\"token\":\"$TOKEN_F44\"}"
expect_err "não-membro NÃO cria cargo (§44)" "não é membro"
act x createRole "{\"groupId\":\"$GID43\",\"name\":\"Intruso\",\"color\":\"#ef4444\",\"token\":\"$TOKEN_E44\"}"
expect_err "membro sem manageRoles NÃO cria cargo (§44)" "gerenciar cargos"
# Admin atribui Gerente a D44; D44 passa a ter manageRoles.
act x assignRole "{\"groupId\":\"$GID43\",\"memberId\":\"$MID_D44\",\"roleId\":\"$ROLE_MGR44\",\"assign\":true,\"token\":\"$TOKEN_A43\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
m=[m for m in g['members'] if m['userId']=='$UID_D44'][0]
assert '$ROLE_MGR44' in m['roleIds'], m
" <<<"$OUT" && ok "admin atribui Gerente a D44 (§44)" || bad "atribuir Gerente a D44 (§44)" "$OUT"
# D44 (com manageRoles) cria cargo e atribui Moderador a E44.
act x createRole "{\"groupId\":\"$GID43\",\"name\":\"Ajudante\",\"color\":\"#a855f7\",\"token\":\"$TOKEN_D44\"}"
ROLE_AJU44=$(has "['data']['roleId']")
[ -n "$ROLE_AJU44" ] && [ "$ROLE_AJU44" != "None" ] && ok "membro com manageRoles cria cargo (§44)" || bad "criar cargo com manageRoles (§44)" "$OUT"
act x assignRole "{\"groupId\":\"$GID43\",\"memberId\":\"$MID_E44\",\"roleId\":\"$ROLE_AJU44\",\"assign\":true,\"token\":\"$TOKEN_D44\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
m=[m for m in g['members'] if m['userId']=='$UID_E44'][0]
assert '$ROLE_AJU44' in m['roleIds'], m
" <<<"$OUT" && ok "membro com manageRoles atribui cargo (§44)" || bad "atribuir cargo com manageRoles (§44)" "$OUT"
# Hierarquia (1.0.14): D44 só gerencia cargos ABAIXO do Gerente — o
# Moderador está acima dele (posição menor) e é barrado.
act x assignRole "{\"groupId\":\"$GID43\",\"memberId\":\"$MID_E44\",\"roleId\":\"$ROLE_MOD44\",\"assign\":true,\"token\":\"$TOKEN_D44\"}"
expect_err "membro com manageRoles NÃO atribui cargo acima do seu (§44)" "abaixo do seu cargo mais alto"
# E44 (sem manageRoles) não atribui nem remove cargo.
act x assignRole "{\"groupId\":\"$GID43\",\"memberId\":\"$MID_A44\",\"roleId\":\"$ROLE_MOD44\",\"assign\":true,\"token\":\"$TOKEN_E44\"}"
expect_err "membro sem manageRoles NÃO atribui cargo (§44)" "gerenciar cargos"
# O cargo Admin só pode ser atribuído/removido pelo admin do grupo
# (ou do app): D44, mesmo com manageRoles, é barrado.
act x assignRole "{\"groupId\":\"$GID43\",\"memberId\":\"$MID_E44\",\"roleId\":\"$ROLE_ADMIN44\",\"assign\":true,\"token\":\"$TOKEN_D44\"}"
expect_err "cargo Admin NÃO é atribuído por quem só tem manageRoles (§44)" "Só o admin pode atribuir"
# O admin do grupo atribui e depois remove o Admin de E44.
act x assignRole "{\"groupId\":\"$GID43\",\"memberId\":\"$MID_E44\",\"roleId\":\"$ROLE_ADMIN44\",\"assign\":true,\"token\":\"$TOKEN_A43\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
m=[m for m in g['members'] if m['userId']=='$UID_E44'][0]
assert '$ROLE_ADMIN44' in m['roleIds'], m
" <<<"$OUT" && ok "admin do grupo atribui o cargo Admin (§44)" || bad "atribuir Admin pelo admin (§44)" "$OUT"
act x assignRole "{\"groupId\":\"$GID43\",\"memberId\":\"$MID_E44\",\"roleId\":\"$ROLE_ADMIN44\",\"assign\":false,\"token\":\"$TOKEN_A43\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
m=[m for m in g['members'] if m['userId']=='$UID_E44'][0]
assert '$ROLE_ADMIN44' not in m['roleIds'], m
" <<<"$OUT" && ok "admin do grupo remove o cargo Admin (§44)" || bad "remover Admin pelo admin (§44)" "$OUT"
# D44 remove o Ajudante de E44 (assign false).
act x assignRole "{\"groupId\":\"$GID43\",\"memberId\":\"$MID_E44\",\"roleId\":\"$ROLE_AJU44\",\"assign\":false,\"token\":\"$TOKEN_D44\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
m=[m for m in g['members'] if m['userId']=='$UID_E44'][0]
assert '$ROLE_AJU44' not in m['roleIds'], m
" <<<"$OUT" && ok "remover cargo com manageRoles (§44)" || bad "remover cargo com manageRoles (§44)" "$OUT"
# Renomear cargo (D44) e travas do Admin: não renomeia nem apaga.
act x updateRole "{\"groupId\":\"$GID43\",\"roleId\":\"$ROLE_AJU44\",\"name\":\"Auxiliar\",\"token\":\"$TOKEN_D44\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
r=[r for r in g['roles'] if r['id']=='$ROLE_AJU44'][0]
assert r['name']=='Auxiliar', r
" <<<"$OUT" && ok "renomear cargo (§44)" || bad "renomear cargo (§44)" "$OUT"
act x updateRole "{\"groupId\":\"$GID43\",\"roleId\":\"$ROLE_ADMIN44\",\"name\":\"Chefe\",\"token\":\"$TOKEN_A43\"}"
expect_err "cargo Admin NÃO pode ser renomeado (§44)" "não pode ser renomeado"
act x deleteRole "{\"groupId\":\"$GID43\",\"roleId\":\"$ROLE_ADMIN44\",\"token\":\"$TOKEN_A43\"}"
expect_err "cargo Admin NÃO pode ser apagado (§44)" "não pode ser apagado"
# Permissões do cargo: D44 dá kick ao Ajudante e confere no estado.
act x setRolePermissions "{\"groupId\":\"$GID43\",\"roleId\":\"$ROLE_AJU44\",\"permissions\":{\"kick\":true},\"token\":\"$TOKEN_D44\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
r=[r for r in g['roles'] if r['id']=='$ROLE_AJU44'][0]
assert r['permissions'].get('kick') is True, r
" <<<"$OUT" && ok "editar permissões do cargo (§44)" || bad "editar permissões do cargo (§44)" "$OUT"
# Reordenar: Moderador passa para o topo (posição 0).
act x getState "{\"token\":\"$TOKEN_A43\"}"
ORDER44=$(python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
ids=[r['id'] for r in sorted(g['roles'], key=lambda r: r['position'])]
ids.remove('$ROLE_MOD44'); ids.insert(0, '$ROLE_MOD44')
print(json.dumps(ids))
" <<<"$OUT")
act x reorderRoles "{\"groupId\":\"$GID43\",\"roleIds\":$ORDER44,\"token\":\"$TOKEN_A43\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
r=[r for r in g['roles'] if r['id']=='$ROLE_MOD44'][0]
assert r['position']==0, r
" <<<"$OUT" && ok "reordenar cargos (§44)" || bad "reordenar cargos (§44)" "$OUT"
# Apagar o cargo Ajudante (D44) e conferir que sumiu do estado.
act x deleteRole "{\"groupId\":\"$GID43\",\"roleId\":\"$ROLE_AJU44\",\"token\":\"$TOKEN_D44\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']
g=[x for x in d['groups'] if x['id']=='$GID43'][0]
assert all(r['id']!='$ROLE_AJU44' for r in g['roles']), [r['id'] for r in g['roles']]
" <<<"$OUT" && ok "apagar cargo (§44)" || bad "apagar cargo (§44)" "$OUT"

# 45. Banners liberados para TODOS (1.0.14): usuário comum novinho
# (nem admin, sem nada comprado) vê bannersFree e os 85 no estado,
# pega banner grátis sem debitar Coins e equipa qualquer banner do
# catálogo sem comprar antes; formato inválido continua rejeitado.
act x registerAccount '{"displayName":"Usuário A45","username":"usuario_a45","email":"a45@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_A45=$(has "['data']['token']")
[ -n "$TOKEN_A45" ] && [ "$TOKEN_A45" != "None" ] && ok "A45 registrado (§45)" || bad "A45 registrado (§45)" "$OUT"
act x getState "{\"token\":\"$TOKEN_A45\"}"
expect_eq "bannersFree true para usuário comum novo (§45)" "['data']['bannersFree']" "True"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
assert len(d['profile']['ownedBanners'])==85, len(d['profile']['ownedBanners'])
" <<<"$OUT" && ok "usuário comum novo tem os 85 banners no estado (§45)" || bad "85 banners do usuário novo (§45)" "$OUT"
act x getState "{\"token\":\"$TOKEN_A45\"}"
COINS_A45_BEFORE=$(has "['data']['profile']['coins']")
act x buyBanner "{\"bannerId\":\"tibia-3\",\"token\":\"$TOKEN_A45\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']['state']['profile']
assert 'tibia-3' in d['ownedBanners'], d
assert d['coins']==$COINS_A45_BEFORE, d
" <<<"$OUT" && ok "buyBanner grátis sem debitar Coins (§45)" || bad "buyBanner grátis (§45)" "$OUT"
act x setProfileBanner "{\"bannerUrl\":\"banner:cod-5\",\"token\":\"$TOKEN_A45\"}"
act x getState "{\"token\":\"$TOKEN_A45\"}"
expect_eq "equipar banner sem comprar aceito (§45)" "['data']['profile']['bannerUrl']" "banner:cod-5"
act x buyBanner "{\"bannerId\":\"banner_invalido\",\"token\":\"$TOKEN_A45\"}"
expect_err "buyBanner com formato inválido rejeitado (§45)" "Banner inválido"

# 46. Servidores ICE da voz P2P com TURN (1.0.14): usuário comum logado
# recebe STUN + TURN da VPS com credencial efêmera (username
# "<expiração>:<apiKey>", credential = base64(HMAC-SHA1(secret,
# username)), expiração ~6h); sem token ou com token inválido, rejeitado.
# O servidor de teste roda com LIVEKIT_URL/KEY/SECRET dummy (o mint é
# HMAC puro — não contata a VPS). Sem LiveKit configurado, a mesma ação
# devolveria só o STUN (ver o unit /tmp/finfo-1014-turn-unit.ts).
act x getIceServers "{\"token\":\"$TOKEN_A45\"}"
expect_eq "getIceServers: TURN configurado (§46)" "['data']['turnConfigured']" "True"
python3 -c "
import sys,json,hmac,hashlib,base64,time
d=json.load(sys.stdin)['data']
servers=d['iceServers']
assert len(servers)==2, servers
assert servers[0]=={'urls':['stun:stun.l.google.com:19302']}, servers[0]
turn=servers[1]
assert turn['urls']==['turn:srv2249740.hstgr.cloud:3478','turn:srv2249740.hstgr.cloud:3478?transport=tcp'], turn
user=turn['username']
exp, key = user.split(':',1)
assert key=='teste-chave-1014', user
assert abs(int(exp) - (int(time.time())+21600)) < 300, exp
want=base64.b64encode(hmac.new(b'teste-segredo-1014', user.encode(), hashlib.sha1).digest()).decode()
assert turn['credential']==want, turn['credential']
assert abs(d['expiresAt'] - (int(time.time())+21600)) < 300, d['expiresAt']
" <<<"$OUT" && ok "getIceServers: STUN + TURN com credencial HMAC válida (§46)" || bad "getIceServers TURN (§46)" "$OUT"
act x getIceServers '{"token":""}'
expect_err "getIceServers sem token rejeitado (§46)" "token"
act x getIceServers '{"token":"sessao-invalida"}'
expect_err "getIceServers com token inválido rejeitado (§46)" "Sessão expirada"

# 47. VIP para todos (1.0.14): o fundador já nasce com VIP (1.0.9) e quem
# entra por convite ganha o cargo VIP na hora (grantVipRole no
# joinByInvite); o VIP continua sendo só selo/cor âmbar, sem permissões.
act x registerAccount '{"displayName":"Usuário A47","username":"usuario_a47","email":"a47@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_A47=$(has "['data']['token']")
[ -n "$TOKEN_A47" ] && [ "$TOKEN_A47" != "None" ] && ok "A47 registrado (§47)" || bad "A47 registrado (§47)" "$OUT"
act x createGroup "{\"name\":\"Grupo VIP47\",\"icon\":\"👑\",\"tier\":\"standard\",\"token\":\"$TOKEN_A47\"}"
GID47=$(has "['data']['groupId']"); CODE47=$(has "['data']['inviteCode']")
[ -n "$GID47" ] && [ "$GID47" != "None" ] && ok "grupo VIP47 criado (§47)" || bad "grupo VIP47 (§47)" "$OUT"
act x getState "{\"token\":\"$TOKEN_A47\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
g=[x for x in d['groups'] if x['id']=='$GID47'][0]
vip=[r for r in g['roles'] if r['name']=='VIP']
assert len(vip)==1, g['roles']
assert vip[0]['color']=='#f59e0b', vip[0]
assert vip[0]['permissions']=={}, vip[0]
me=[m for m in g['members'] if m.get('isSelf')]
assert me and vip[0]['id'] in me[0]['roleIds'], me
" <<<"$OUT" && ok "fundador já nasce com o cargo VIP (§47)" || bad "fundador com VIP (§47)" "$OUT"
act x registerAccount '{"displayName":"Usuário B47","username":"usuario_b47","email":"b47@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_B47=$(has "['data']['token']")
[ -n "$TOKEN_B47" ] && [ "$TOKEN_B47" != "None" ] && ok "B47 registrado (§47)" || bad "B47 registrado (§47)" "$OUT"
act x joinByInvite "{\"code\":\"$CODE47\",\"token\":\"$TOKEN_B47\"}"
expect_eq "B47 entra no grupo pelo convite (§47)" "['data']['groupId']" "$GID47"
act x getState "{\"token\":\"$TOKEN_B47\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
g=[x for x in d['groups'] if x['id']=='$GID47'][0]
vip=[r for r in g['roles'] if r['name']=='VIP'][0]
me=[m for m in g['members'] if m.get('isSelf')]
assert me and vip['id'] in me[0]['roleIds'], me
# VIP sem cor no nome (1.0.15): quem entra só com o VIP não tem cor de
# cargo no nome (null) — o selo VIP continua no cartão e na lista.
assert me[0]['highestRoleColor'] is None, me[0]
" <<<"$OUT" && ok "quem entra por convite já nasce com o cargo VIP (§47)" || bad "joiner com VIP (§47)" "$OUT"

# 48. Imagem do grupo até 5 MB (1.0.14): updateGroup aceita data URL de
# ~4 MB (abaixo do limite de 7M de caracteres no servidor) e rejeita uma
# acima de 5 MB com a mensagem certa. O corpo vai por python (urllib) e
# não por argumento de shell — 7 MB estourariam o ARG_MAX do curl.
python3 -c "
import json,urllib.request
body=json.dumps({'action':'updateGroup','args':{'groupId':'$GID47','icon':'data:image/png;base64,'+'A'*5300000,'token':'$TOKEN_A47'}})
req=urllib.request.Request('$BASE/actions', data=body.encode(), headers={'content-type':'application/json'})
d=json.load(urllib.request.urlopen(req))
assert 'error' not in d, d.get('error')
" && ok "updateGroup aceita ícone de ~4 MB (§48)" || bad "updateGroup ícone 4 MB (§48)" ""
act x getState "{\"token\":\"$TOKEN_A47\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
g=[x for x in d['groups'] if x['id']=='$GID47'][0]
assert g['icon'].startswith('data:image/png;base64,'), g['icon'][:60]
assert len(g['icon']) > 5000000, len(g['icon'])
" <<<"$OUT" && ok "ícone de ~4 MB gravado no grupo (§48)" || bad "ícone 4 MB gravado (§48)" "$OUT"
python3 -c "
import json,urllib.request,urllib.error
body=json.dumps({'action':'updateGroup','args':{'groupId':'$GID47','icon':'data:image/png;base64,'+'A'*7100000,'token':'$TOKEN_A47'}})
req=urllib.request.Request('$BASE/actions', data=body.encode(), headers={'content-type':'application/json'})
try:
    d=json.load(urllib.request.urlopen(req))
    err=d.get('error','')
except urllib.error.HTTPError as e:
    err=json.load(e).get('error','')
assert 'máx. 5 MB' in err, err
" && ok "updateGroup rejeita ícone acima de 5 MB (§48)" || bad "updateGroup ícone acima de 5 MB (§48)" ""

# 49. Fundador sem sufixo no nome (1.0.14): o "(Fundador)" saiu do nome
# (lista, cartão, mensagens) e virou um selo discreto no cartão de
# perfil; o dono continua registrado em groups.created_by (o cliente
# usa createdBy para o selo). Linhas legadas ainda trazem o sufixo no
# banco — o servidor o tira na exibição e nas mensagens novas.
act x registerAccount '{"displayName":"Usuário A49","username":"usuario_a49","email":"a49@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_A49=$(has "['data']['token']")
UID_A49=$(has "['data']['account']['id']")
[ -n "$TOKEN_A49" ] && [ "$TOKEN_A49" != "None" ] && ok "A49 registrado (§49)" || bad "A49 registrado (§49)" "$OUT"
act x createGroup "{\"name\":\"Grupo Fund49\",\"icon\":\"👑\",\"tier\":\"standard\",\"token\":\"$TOKEN_A49\"}"
GID49=$(has "['data']['groupId']")
[ -n "$GID49" ] && [ "$GID49" != "None" ] && ok "grupo Fund49 criado (§49)" || bad "grupo Fund49 (§49)" "$OUT"
act x getState "{\"token\":\"$TOKEN_A49\"}"
python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
g=[x for x in d['groups'] if x['id']=='$GID49'][0]
me=[m for m in g['members'] if m.get('isSelf')][0]
assert me['name']=='Usuário A49', me
assert '(Fundador)' not in me['name'], me
assert g['createdBy']=='$UID_A49', g
admin=[r for r in g['roles'] if r['name']=='Admin'][0]
assert admin['permissions'].get('administrator') is True, admin
print('ROOM:'+g['rooms'][0]['id'])
" <<<"$OUT" > /tmp/finfo-49-room.txt && ok "fundador com nome limpo e createdBy certo (§49)" || bad "fundador nome/createdBy (§49)" "$OUT"
RID49=$(grep -o 'ROOM:.*' /tmp/finfo-49-room.txt | cut -d: -f2)
act x sendMessage "{\"groupId\":\"$GID49\",\"roomId\":\"$RID49\",\"text\":\"Olá Fund49\",\"token\":\"$TOKEN_A49\"}"
expect_eq "mensagem do fundador sem sufixo (§49)" "['data']['message']['senderName']" "Usuário A49"
act x updateDisplayName "{\"token\":\"$TOKEN_A49\",\"displayName\":\"Usuário A49 Novo\"}"
expect_eq "updateDisplayName: nome novo (§49)" "['data']['account']['displayName']" "Usuário A49 Novo"
act x listMessages "{\"roomId\":\"$RID49\",\"limit\":200,\"token\":\"$TOKEN_A49\"}"
expect_eq "mensagem antiga do fundador sem sufixo após renomear (§49)" "['data']['messages'][-1]['senderName']" "Usuário A49 Novo"

# 50. Cargos: hierarquia + Administrador (1.0.14, regras do Discord).
# Um usuário só gerencia/atribui cargos ABAIXO do seu cargo mais alto
# (o servidor reforça; o dono do grupo e o admin do app passam
# sempre); a permissão Administrador concede todas as permissões e só
# pode ser concedida por quem já a tem.
act x registerAccount '{"displayName":"Usuário A50","username":"usuario_a50","email":"a50@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_A50=$(has "['data']['token']")
[ -n "$TOKEN_A50" ] && [ "$TOKEN_A50" != "None" ] && ok "A50 registrado (§50)" || bad "A50 registrado (§50)" "$OUT"
act x createGroup "{\"name\":\"Grupo Cargos50\",\"icon\":\"🛡️\",\"tier\":\"standard\",\"token\":\"$TOKEN_A50\"}"
GID50=$(has "['data']['groupId']"); CODE50=$(has "['data']['inviteCode']")
[ -n "$GID50" ] && [ "$GID50" != "None" ] && ok "grupo Cargos50 criado (§50)" || bad "grupo Cargos50 (§50)" "$OUT"
act x registerAccount '{"displayName":"Usuário B50","username":"usuario_b50","email":"b50@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_B50=$(has "['data']['token']")
act x registerAccount '{"displayName":"Usuário C50","username":"usuario_c50","email":"c50@teste.com","password":"senha123","dateOfBirth":631152000000,"acceptedPrivacy":true,"acceptedTerms":true}'
TOKEN_C50=$(has "['data']['token']")
act x joinByInvite "{\"code\":\"$CODE50\",\"token\":\"$TOKEN_B50\"}"
expect_eq "B50 entra no grupo (§50)" "['data']['groupId']" "$GID50"
act x joinByInvite "{\"code\":\"$CODE50\",\"token\":\"$TOKEN_C50\"}"
expect_eq "C50 entra no grupo (§50)" "['data']['groupId']" "$GID50"
act x createRole "{\"groupId\":\"$GID50\",\"name\":\"Mod\",\"color\":\"#0ea5e9\",\"permissions\":{\"manageRoles\":true},\"token\":\"$TOKEN_A50\"}"
RID_MOD=$(has "['data']['roleId']")
[ -n "$RID_MOD" ] && [ "$RID_MOD" != "None" ] && ok "cargo Mod criado (§50)" || bad "cargo Mod (§50)" "$OUT"
act x createRole "{\"groupId\":\"$GID50\",\"name\":\"Ajudante\",\"color\":\"#10b981\",\"permissions\":{},\"token\":\"$TOKEN_A50\"}"
RID_AJ=$(has "['data']['roleId']")
[ -n "$RID_AJ" ] && [ "$RID_AJ" != "None" ] && ok "cargo Ajudante criado (§50)" || bad "cargo Ajudante (§50)" "$OUT"
act x getState "{\"token\":\"$TOKEN_B50\"}"
MID_B50=$(python3 -c "import sys,json; d=json.load(sys.stdin)['data']; g=[x for x in d['groups'] if x['id']=='$GID50'][0]; print([m for m in g['members'] if m.get('isSelf')][0]['id'])" <<<"$OUT")
act x getState "{\"token\":\"$TOKEN_C50\"}"
MID_C50=$(python3 -c "import sys,json; d=json.load(sys.stdin)['data']; g=[x for x in d['groups'] if x['id']=='$GID50'][0]; print([m for m in g['members'] if m.get('isSelf')][0]['id'])" <<<"$OUT")
act x assignRole "{\"groupId\":\"$GID50\",\"memberId\":\"$MID_B50\",\"roleId\":\"$RID_MOD\",\"assign\":true,\"token\":\"$TOKEN_A50\"}"
python3 -c "import sys,json; d=json.load(sys.stdin); sys.exit(0 if 'error' not in d else 1)" <<<"$OUT" && ok "dono atribui Mod a B50 (§50)" || bad "atribuir Mod a B50 (§50)" "$OUT"
act x assignRole "{\"groupId\":\"$GID50\",\"memberId\":\"$MID_C50\",\"roleId\":\"$RID_MOD\",\"assign\":true,\"token\":\"$TOKEN_B50\"}"
expect_err "B50 não atribui o próprio cargo Mod (§50)" "abaixo do seu cargo mais alto"
act x assignRole "{\"groupId\":\"$GID50\",\"memberId\":\"$MID_C50\",\"roleId\":\"$RID_AJ\",\"assign\":true,\"token\":\"$TOKEN_B50\"}"
python3 -c "import sys,json; d=json.load(sys.stdin); sys.exit(0 if 'error' not in d else 1)" <<<"$OUT" && ok "B50 atribui Ajudante (abaixo do seu cargo) (§50)" || bad "B50 atribuir Ajudante (§50)" "$OUT"
act x createRole "{\"groupId\":\"$GID50\",\"name\":\"FalsoAdmin\",\"color\":\"#f43f5e\",\"permissions\":{\"administrator\":true},\"token\":\"$TOKEN_B50\"}"
expect_err "B50 não cria cargo com Administrador (§50)" "Só quem tem a permissão Administrador"
act x deleteRole "{\"groupId\":\"$GID50\",\"roleId\":\"$RID_MOD\",\"token\":\"$TOKEN_B50\"}"
expect_err "B50 não apaga o próprio cargo Mod (§50)" "abaixo do seu cargo mais alto"
act x updateRole "{\"groupId\":\"$GID50\",\"roleId\":\"$RID_MOD\",\"position\":0,\"token\":\"$TOKEN_B50\"}"
expect_err "B50 não sobe o Mod para o topo (§50)" "abaixo do seu cargo mais alto"
act x setRolePermissions "{\"groupId\":\"$GID50\",\"roleId\":\"$RID_AJ\",\"permissions\":{\"administrator\":true},\"token\":\"$TOKEN_B50\"}"
expect_err "B50 não concede Administrador ao Ajudante (§50)" "Só quem tem a permissão Administrador"
python3 -c "
import json,urllib.request,urllib.error
def call(action, args):
    body=json.dumps({'action':action,'args':args})
    req=urllib.request.Request('$BASE/actions', data=body.encode(), headers={'content-type':'application/json'})
    try:
        return json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e:
        return json.load(e)
st=call('getState', {'token':'$TOKEN_A50'})['data']
g=[x for x in st['groups'] if x['id']=='$GID50'][0]
order=[r['id'] for r in sorted(g['roles'], key=lambda r: r['position'])]
assert len(order)==4, order
admin, vip, mod, aj = order
bad=call('reorderRoles', {'groupId':'$GID50','roleIds':[admin,mod,vip,aj],'token':'$TOKEN_B50'})
assert 'abaixo do seu cargo mais alto' in bad.get('error',''), bad
bad2=call('reorderRoles', {'groupId':'$GID50','roleIds':[admin,vip,aj,mod],'token':'$TOKEN_B50'})
assert 'abaixo do seu cargo mais alto' in bad2.get('error',''), bad2
okd=call('reorderRoles', {'groupId':'$GID50','roleIds':[admin,vip,aj,mod],'token':'$TOKEN_A50'})
assert 'error' not in okd, okd
okd2=call('reorderRoles', {'groupId':'$GID50','roleIds':[admin,vip,mod,aj],'token':'$TOKEN_A50'})
assert 'error' not in okd2, okd2
" && ok "hierarquia na reordenação de cargos (§50)" || bad "reordenação de cargos (§50)" ""
act x createRole "{\"groupId\":\"$GID50\",\"name\":\"SuperAdmin\",\"color\":\"#f43f5e\",\"permissions\":{\"administrator\":true},\"token\":\"$TOKEN_A50\"}"
RID_SA=$(has "['data']['roleId']")
[ -n "$RID_SA" ] && [ "$RID_SA" != "None" ] && ok "dono cria cargo com Administrador (§50)" || bad "criar SuperAdmin (§50)" "$OUT"
act x assignRole "{\"groupId\":\"$GID50\",\"memberId\":\"$MID_C50\",\"roleId\":\"$RID_SA\",\"assign\":true,\"token\":\"$TOKEN_A50\"}"
python3 -c "import sys,json; d=json.load(sys.stdin); sys.exit(0 if 'error' not in d else 1)" <<<"$OUT" && ok "dono atribui SuperAdmin a C50 (§50)" || bad "atribuir SuperAdmin (§50)" "$OUT"
act x createRole "{\"groupId\":\"$GID50\",\"name\":\"Teste\",\"color\":\"#a855f7\",\"permissions\":{},\"token\":\"$TOKEN_C50\"}"
RID_TESTE=$(has "['data']['roleId']")
[ -n "$RID_TESTE" ] && [ "$RID_TESTE" != "None" ] && ok "Administrador concede gerenciar cargos (§50)" || bad "C50 criar cargo com Administrador (§50)" "$OUT"
act x deleteRole "{\"groupId\":\"$GID50\",\"roleId\":\"$RID_AJ\",\"token\":\"$TOKEN_A50\"}"
python3 -c "import sys,json; d=json.load(sys.stdin); sys.exit(0 if 'error' not in d else 1)" <<<"$OUT" && ok "dono apaga Ajudante (§50)" || bad "dono apagar Ajudante (§50)" "$OUT"

echo "----------------------------------------"
echo "PASS=$PASS FAIL=$FAIL"
[ "$FAIL" -eq 0 ]
