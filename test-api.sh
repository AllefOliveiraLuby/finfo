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
act x registerAccount '{"displayName":"Usuário Teste","username":"usuario_teste","email":"usuario@teste.com","password":"senha123"}'
TOKEN=$(has "['data']['token']")
[ -n "$TOKEN" ] && [ "$TOKEN" != "None" ] && ok "registro cria conta + token" || bad "registro" "$OUT"
expect_eq "registro: username" "['data']['account']['username']" "usuario_teste"

# 4. registro duplicado rejeitado
act x registerAccount '{"displayName":"Outro","username":"usuario_teste","email":"outro@teste.com","password":"senha123"}'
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
act x loginAccount '{"identifier":"usuario_teste","password":"nova456"}'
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
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"Olha esse print\",\"image\":\"$IMG1\"}"
expect_eq "sendMessage texto+print: image volta" "['data']['message']['image'][:22]" "data:image/png;base64,"
expect_eq "sendMessage texto+print: texto volta" "['data']['message']['text']" "Olha esse print"
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"\",\"image\":\"$IMG1\"}"
expect_eq "sendMessage só print: image volta" "['data']['message']['image'][:22]" "data:image/png;base64,"
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"x\",\"image\":\"data:text/plain;base64,abcd\"}"
expect_err "sendMessage imagem inválida rejeitada" "Imagem inválida"
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"\",\"image\":null}"
expect_err "sendMessage sem texto nem print rejeitada" "Escreva uma mensagem"
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200}"
expect_eq "listMessages traz o print" "['data']['messages'][-1]['image'][:22]" "data:image/png;base64,"
act x updateDisplayName "{\"token\":\"$TOKEN\",\"displayName\":\"Usuário Novo\"}"
expect_eq "updateDisplayName: nome novo" "['data']['account']['displayName']" "Usuário Novo"
act x getSession "{\"token\":\"$TOKEN\"}"
expect_eq "getSession reflete o nome novo" "['data']['account']['displayName']" "Usuário Novo"
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200}"
expect_eq "mensagem antiga passa a mostrar o nome novo" "['data']['messages'][1]['senderName']" "Usuário Novo (Fundador)"
act x updateDisplayName "{\"token\":\"$TOKEN\",\"displayName\":\"\"}"
expect_err "updateDisplayName vazio rejeitado" "Digite um nome"
act x updateDisplayName "{\"token\":\"$TOKEN\",\"displayName\":\"1234567890123456789012345678901\"}"
expect_err "updateDisplayName com 31 chars rejeitado" "30 caracteres"
act x updateDisplayName "{\"token\":\"sessao-invalida\",\"displayName\":\"X\"}"
expect_err "updateDisplayName sem sessão rejeitado" "Sessão expirada"

# 17. apagar/editar mensagem, só o autor (Task 5)
act x registerAccount '{"displayName":"Segundo Usuário","username":"usuario_b","email":"b@teste.com","password":"senha123"}'
TOKEN_B=$(has "['data']['token']")
[ -n "$TOKEN_B" ] && [ "$TOKEN_B" != "None" ] && ok "segundo usuário registrado" || bad "segundo usuário" "$OUT"
UID_A=$(curl -s -X POST "$BASE/actions" -H 'content-type: application/json' -d "{\"action\":\"getSession\",\"args\":{\"token\":\"$TOKEN\"}}" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['account']['id'])")
UID_B=$(curl -s -X POST "$BASE/actions" -H 'content-type: application/json' -d "{\"action\":\"getSession\",\"args\":{\"token\":\"$TOKEN_B\"}}" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['account']['id'])")
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"Mensagem para editar\",\"token\":\"$TOKEN\"}"
MID2=$(has "['data']['message']['id']")
[ "$(has "['data']['message']['authorId']")" != "None" ] && ok "sendMessage com token registra authorId" || bad "authorId" "$OUT"
act x editMessage "{\"token\":\"$TOKEN_B\",\"messageId\":$MID2,\"text\":\"hack\"}"
expect_err "outro usuário não edita" "Só quem escreveu"
act x deleteMessage "{\"token\":\"$TOKEN_B\",\"messageId\":$MID2}"
expect_err "outro usuário não apaga" "Só quem escreveu"
act x editMessage "{\"token\":\"$TOKEN\",\"messageId\":$MID2,\"text\":\"Mensagem editada\"}"
expect_eq "autor edita: texto novo" "['data']['message']['text']" "Mensagem editada"
expect_eq "autor edita: edited" "['data']['message']['edited']" "True"
act x editMessage "{\"token\":\"$TOKEN\",\"messageId\":$MID2,\"text\":\"\"}"
expect_err "editar com texto vazio rejeitado" "Escreva o texto"
act x deleteMessage "{\"token\":\"$TOKEN\",\"messageId\":$MID2}"
expect_eq "autor apaga: ok" "['data']['ok']" "True"
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200}"
python3 -c "import sys,json; d=json.load(sys.stdin); ids=[m['id'] for m in d['data']['messages']]; sys.exit(0 if $MID2 not in ids else 1)" <<<"$OUT" && ok "mensagem apagada some da listagem" || bad "mensagem apagada ainda lista" "$OUT"
act x deleteMessage "{\"token\":\"$TOKEN\",\"messageId\":$MID}"
expect_err "mensagem sem autor (sem token) não pode ser apagada" "Só quem escreveu"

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
act x listPinned "{\"roomId\":\"$RID\"}"
expect_eq "listPinned traz 1" "['data']['messages'].__len__()" "1"
act x togglePin "{\"token\":\"$TOKEN\",\"messageId\":$MID}"
expect_eq "desafixar: pinned false" "['data']['pinned']" "False"
act x setTyping "{\"token\":\"$TOKEN\",\"roomId\":\"$RID\"}"
expect_eq "setTyping ok" "['data']['ok']" "True"
act x listTyping "{\"roomId\":\"$RID\",\"token\":\"$TOKEN_B\"}"
expect_eq "listTyping mostra quem digita (para o outro usuário)" "['data']['typing'][0]['displayName']" "Usuário Novo"
act x listTyping "{\"roomId\":\"$RID\",\"token\":\"$TOKEN\"}"
expect_eq "listTyping não mostra a si mesmo" "['data']['typing'].__len__()" "0"
act x searchMessages "{\"roomId\":\"$RID\",\"query\":\"Olá FinFo\"}"
expect_eq "searchMessages acha por palavra" "['data']['messages'].__len__()" "1"
act x searchMessages "{\"roomId\":\"$RID\",\"query\":\"zzznada\"}"
expect_eq "searchMessages sem resultado" "['data']['messages'].__len__()" "0"
act x linkPreview '{"url":"https://example.invalid/pagina"}'
expect_eq "linkPreview sem leitura: domain" "['data']['domain']" "example.invalid"
expect_eq "linkPreview sem leitura: title null" "['data']['title']" "None"
act x linkPreview '{"url":"ftp://example.com/x"}'
expect_err "linkPreview só http(s)" "Só links http"

# 19. PV entre dois usuários + lista de conversas (Task 6)
PEER=$(curl -s -X POST "$BASE/actions" -H 'content-type: application/json' -d '{"action":"getState","args":{}}' | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['groups'][0]['members'][0]['id'])")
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
assert names==['Segundo Usuário','Usuário Novo (Fundador)'], names
selves=[m['name'] for m in ms if m['isSelf']]
assert selves==['Usuário Novo (Fundador)'], selves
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
expect_eq "msg A: remetente A" "['data']['message']['senderName']" "Usuário Novo (Fundador)"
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
assert names==['Segundo Usuário','Usuário Renomeado (Fundador)'], names
" <<<"$OUT" && ok "renomear A não renomeia B (membros)" || bad "renomear A afetou B" "$OUT"
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200}"
python3 -c "
import sys,json
ms={m['id']: m['senderName'] for m in json.load(sys.stdin)['data']['messages']}
assert ms[$MIDA]=='Usuário Renomeado (Fundador)', ms
assert ms[$MIDB]=='Segundo Usuário', ms
" <<<"$OUT" && ok "renomear A: msg A muda, msg B fica" || bad "renomear A nas mensagens" "$OUT"
# getState sem token continua funcionando (fallback do isSelf gravado)
act x getState '{}'
expect_eq "getState sem token: 2 membros" "['data']['groups'][0]['members'].__len__()" "2"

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
