# FinFo desktop — app Electron (Windows)

Janela Electron (Chromium + Node, mesma tecnologia do Discord) que carrega o
FinFo hospedado. Não substitui o app Tauri (`desktop/`) ainda: os dois
convivem até o Electron ser provado no Windows. **Não mexa nos arquivos do
Tauri.**

## Como a janela carrega o cliente

A v1 carrega a **URL hospedada**, exatamente como o Tauri faz — não embute o
`client/dist` no instalador. Motivo: o cliente chama a API por caminhos
relativos (`POST /actions`, mesma origem), o login Google usa redirect para
`https://finfo.rtsystems.app/auth/google/callback` e a rota de convite
`/invite/<code>` é servida pelo servidor como SPA. Carregar o bundle local
(`file://`) quebraria tudo isso sem mudanças no cliente. A regra de paridade
(web = Electron, mesmo bundle, mesma API base) fica intacta por construção.

Qual URL a janela carrega (`main.js`, `resolveAppUrl()`):

| Situação | URL |
| --- | --- |
| `FINFO_URL` definida | essa URL (dev ou outro servidor) |
| App empacotado (instalado) | `https://finfo.rtsystems.app` |
| Dev (`electron .` sem empacotar) | `http://localhost:3000` |

## Rodar localmente

```bash
# 1. Na raiz do repo: dependências + build do cliente (só para o servidor local)
bun install && bun run build

# 2. Aqui (desktop-electron/): dependências do app
npm install

# 3a. Dev contra o servidor local (suba antes: `bun start` na raiz, porta 3000)
npm run dev

# 3b. Dev contra o servidor hospedado
FINFO_URL=https://finfo.rtsystems.app npm run dev

# 3c. Smoke test sem display (Linux): abre a janela, carrega e sai sozinho
FINFO_SMOKE_TEST=1 xvfb-run -a npm run dev

# Rodando como root, o Chromium recusa abrir sem --no-sandbox:
FINFO_SMOKE_TEST=1 xvfb-run -a npx electron . --no-sandbox
```

Não há build do main/preload: são JavaScript puro, sem TypeScript, sem
bundler.

## Captura de tela e voz nativas (Electron)

- **Captura de tela (`main.js` + `preload.js` + cliente):** o main libera
  `media` e `display-capture` no handler da sessão e resolve todo
  `getDisplayMedia` com `setDisplayMediaRequestHandler` — o renderer abre
  o modal próprio (telas/janelas com miniaturas, opção de áudio do
  sistema para telas), grava a escolha com `finfo:set-capture-source` e
  só então chama `getDisplayMedia` (vale para P2P e SFU). O handler
  valida o id contra um `getSources` fresco e, sem escolha gravada,
  resolve com a primeira tela. Áudio do sistema = `loopback` (Windows).
  O botão "⇄ Trocar fonte" no palco/PiP troca a fonte no meio da
  transmissão sem sair da voz. No web, nada muda.
- **Voz:** transporte continua WebRTC/Opus; o ganho nativo é a
  enumeração/permissão pela sessão (rótulos sem a dança de permissão) e o
  indicador "Áudio nativo (Electron)" em Configurações → Voz e Vídeo.
- **RNNoise:** só o esqueleto em `native/rnnoise/` (`binding.gyp`,
  `rnnoise.cc`, `index.js` com degradação graciosa, `README.md` com os
  passos exatos para terminar no Windows + a alternativa WASM). O addon
  NÃO é construído nem incluído no instalador; o workflow
  `desktop-electron.yml` não ganhou passo de build nativo.
- **Smoke test:** o `FINFO_SMOKE_TEST=1` agora também verifica no
  renderer que `window.finfo` expõe `listCaptureSources` /
  `setCaptureSource` / `getAudioInfo` e que `listCaptureSources`
  responde (no Xvfb pode vir lista vazia ou só a tela — o que vale é não
  travar e a superfície existir). Falha com exit code 1 se a superfície
  estiver incompleta.

## Gerar o instalador (.exe)

O build oficial é no GitHub Actions (abaixo) ou num PC Windows:

```powershell
npm run dist
```

Saída: `dist/FinFo_1.0.0_x64-setup.exe` (instalador NSIS, x64) + `latest.yml`
(para o updater) + `FinFo_1.0.0_x64-setup.exe.blockmap` (atualização
diferencial). O instalador **não é assinado** na v1 (ver SmartScreen
abaixo).

**No Linux também funciona** — o `makensis` que o electron-builder usa é
nativo para Linux, mas o build precisa rodar o instalador gerado sob o
Wine (só para extrair o uninstaller) e o Wine com suporte a 32 bits nem
sempre está disponível. Nesta máquina os pacotes i386 do Wine não
instalam (as libs amd64 são builds `+hatch` com versão diferente das
i386 do Ubuntu, e o apt recusa a co-instalação) e o bundle Wine 11 do
electron-builder (`toolsets.wine: "1.0.1"`) não roda executáveis 32 bits
(só tem `x86_64-unix`, sem `i386-unix`). Por isso existe
`scripts/fake-wine/wine`: um "wine" de mentirinha que, em vez de executar
o instalador, extrai o uninstaller dele com o próprio código do
electron-builder (`scripts/extract-uninstaller.js`, o mesmo extrator
usado no macOS). Para gerar o instalador no Linux:

```bash
PATH="$PWD/scripts/fake-wine:$PATH" npm run dist
```

Verificado em 2026-12-07: gerou `FinFo_1.0.0_x64-setup.exe` de
121.296.362 bytes (115,7 MB) com o payload 7z embutido (74 arquivos,
`FinFo.exe` + `resources/app.asar` + `app-update.yml`), `latest.yml`
com o sha512 conferido e blockmap — instalador NSIS completo, só
faltando o teste de instalação num Windows de verdade.

O ícone é referenciado de `../desktop/src-tauri/icons/icon.ico` (o mesmo do
Tauri, sem copiar binários). O nome do artefato (`FinFo_${version}_x64-setup.exe`)
é o mesmo padrão do Tauri.

## Ponte do preload (`window.finfo`)

O renderer **não tem acesso ao Node** (`contextIsolation: true`,
`nodeIntegration: false`, `sandbox: true`). Só existe isto:

| Função | O que faz |
| --- | --- |
| `window.finfo.isDesktop()` | `true` — o cliente pode saber que está no app |
| `window.finfo.getVersion()` | `Promise<string>` — versão do app |
| `window.finfo.getPlatform()` | `"win32"` / `"darwin"` / `"linux"` |
| `window.finfo.onDeepLink(cb)` | registra `cb({ code, url })` para links `finfo://` recebidos com o app aberto; retorna função para cancelar |
| `window.finfo.openGoogleAuth()` | `Promise<boolean>` — abre o login Google no navegador do sistema (ver abaixo) |
| `window.finfo.onAuthToken(cb)` | registra `cb({ token?, error? })` para o token do login Google que voltou pelo deep link `finfo://auth`; retorna função para cancelar |

Não há controles de janela na ponte: a v1 usa a barra de título nativa.
Links externos (fora do domínio do FinFo) abrem no navegador padrão.

## Login Google no desktop (navegador do sistema + deep link)

O Google bloqueia o login dentro da janela do Electron: o user agent
contém `Electron/…`, e o Google serve o fluxo restrito `GeneralOAuthLite`
— na hora de entrar, mostra "This browser or app may not be secure"
(erro `disallowed_useragent`). Por isso o login Google no app NÃO navega
dentro da janela; o fluxo é:

1. O botão "Continuar com o Google" chama `window.finfo.openGoogleAuth()`,
   que abre `https://finfo.rtsystems.app/auth/google?desktop=1` no navegador
   padrão do sistema.
2. O servidor marca o fluxo desktop no `state` do OAuth (prefixo `d1.`)
   e o Google autentica no navegador de verdade.
3. O callback (`/auth/google/callback`) detecta o prefixo e, em vez de
   redirecionar para `/?token=...` (que logaria no navegador, não no app),
   serve uma página que volta para o app por `finfo://auth?token=<sessão>`
   (com botão manual "Abrir o FinFo" se o redirecionamento automático
   for bloqueado). Na falha, a página volta com `finfo://auth?error=<motivo>`.
4. O main recebe o deep link (segunda instância no Windows, `open-url` no
   macOS, argumento na abertura) e envia `finfo:auth-token` ao renderer;
   o cliente guarda a sessão e entra, como no `/?token=...` do web.

Não precisa de cliente OAuth novo no Google Cloud: o `redirect_uri`
continua sendo `https://finfo.rtsystems.app/auth/google/callback` (o
mesmo do cliente Web já registrado). O login web e o login por
usuário/senha não mudam.

## Deep links (`finfo://invite/<code>`)

O protocolo `finfo://` é registrado de dois jeitos (1.0.14):

- **Na instalação:** o `electron-builder.yml` declara `protocols: [{ name:
  FinFo, schemes: [finfo] }]` e o instalador NSIS grava a associação no
  registro do Windows. É o registro que faz o clique no navegador abrir
  o app — sem ele, só o registro em runtime existia e o clique morria em
  silêncio quando o registro falhava ou se perdia.
- **Em runtime:** o `main.js` chama `app.setAsDefaultProtocolClient("finfo")`
  a cada abertura do app empacotado (reforço), com log do resultado — o
  retorno ignorado escondia falhas de registro. Em dev o registro é
  pulado (apontaria para o binário do Electron de desenvolvimento).

- **App fechado:** o SO abre o app com o link na linha de comando; a
  janela abre direto na rota de convite
  (`https://finfo.rtsystems.app/invite/<code>`).
- **App aberto:** segunda instância no Windows (`second-instance`, o link
  chega no argv) ou evento `open-url` no macOS. O main restaura/mostra a
  janela e entrega o convite ao cliente pelo evento `finfo:deep-link`
  (`window.finfo.onDeepLink`, com buffer no preload caso o React ainda
  não tenha assinado) — **sem recarregar a página**, para não derrubar
  uma chamada de voz ativa. Só navega para a rota quando a janela ainda
  não carregou o app.
- **Cliente:** o App assina `onDeepLink` e o código vira o `pendingInvite`
  normal — a tela do convite abre e o fluxo de entrada (ou login)
  continua igual ao do link web. Dentro do próprio app, o botão "Abrir
  no aplicativo FinFo" é escondido (não faz sentido abrir o app de
  dentro dele); o fallback web ("Continuar no navegador") continua
  funcionando em todos os casos.

## Atualização automática (dentro do app)

`electron-updater`, provedor GitHub (`AllefOliveiraLuby/finfo`, repo público
desde 2026-12-07 — releases baixáveis anonimamente, sem token).

**Como funciona para o usuário:** o app verifica se há versão nova sozinho
~12s depois de abrir, em silêncio (sem popup quando já está atualizado).
Em **Configurações do sistema → Atualizações** (só no app instalado; na web
a aba avisa que a web atualiza sozinha ao recarregar a página) dá para ver
a versão instalada, verificar manualmente, baixar a atualização (com barra
de progresso) e clicar em **Reiniciar e instalar**. O app nunca reinicia
sozinho e nunca baixa sem o usuário pedir — o download é manual. Se o
usuário fechar o app com a atualização já baixada, ela instala no
fechamento (`autoInstallOnAppQuit`).

**O que a release precisa ter:** o updater só detecta a versão nova se a
release tiver o **`latest.yml`** junto com o instalador (e o `.blockmap`
para o download diferencial). O passo "Publicar na Release" do workflow
(publica `.exe` + `latest.yml` + `.blockmap`) só roda em tags `v*` — ou
seja, **publicar uma versão nova é criar a tag** (ex.: `v1.0.1`). A release
v1.0.0 ficou sem `latest.yml` porque o `.exe` dela foi anexado à mão, fora
do workflow — por isso os apps 1.0.0 nunca vão se atualizar sozinhos: a
primeira instalação da 1.0.1 é manual, e a partir dela o updater funciona.

**Sem internet / GitHub fora do ar:** a verificação falha em silêncio e a
aba mostra a mensagem em pt-BR ("Sem conexão com a internet ou o GitHub
está fora do ar..."), sem travar o app. Não há chave de assinatura do
updater — o electron-updater com provedor GitHub não exige uma.

**SmartScreen:** sem assinatura, o `.exe` mostra "Editor desconhecido" na
primeira instalação — clicar em "Mais informações → Executar mesmo
assim". A assinatura é feita pela **SignPath Foundation (grátis para
open source)**, ligada no workflow de release (ver "Assinatura de código
(SignPath)" abaixo). Sem a SignPath configurada, o instalador continua
sem assinatura.

## Assinatura de código (SignPath)

O repo é público, tem licença MIT e releases no GitHub Actions, então se
qualifica para o plano Foundation gratuito da SignPath. O workflow
`.github/workflows/desktop-electron.yml` já tem a integração pronta, mas
ela fica **desligada** até a configuração existir — sem ela, o build e a
publicação são exatamente os de antes.

**O que o mantenedor precisa fazer (uma vez, depois da aprovação):**

1. Criar a conta na SignPath e pedir o plano Foundation em
   https://signpath.org/apply (revisão em 1–3 dias úteis; precisa de
   MFA no GitHub e na SignPath).
2. No painel da SignPath, criar o projeto (ex.: slug `finfo`), a política
   de assinatura (ex.: slug `release-signing`) e a configuração de
   artefato para o `.exe` do Windows (ex.: slug `windows-exe`).
3. No repo, em Settings → Secrets and variables → Actions:
   - Secret `SIGNPATH_API_TOKEN`: token da API com papel de submitter no
     projeto (criado em My Profile → API Tokens).
   - Variable `SIGNPATH_ORG_ID`: o ID da organização (GUID).
   - Variable `SIGNPATH_PROJECT_SLUG`: o slug do projeto.
   - Variable `SIGNPATH_POLICY_SLUG`: o slug da política de assinatura.
   - Variable `SIGNPATH_ARTIFACT_SLUG`: o slug da configuração de artefato.

**Como funciona no workflow:** depois do `npm run dist`, o instalador
sem assinatura é enviado como artefato para a SignPath
(`signpath/github-action-submit-signing-request@v3`); o instalador
assinado volta para `desktop-electron/dist-signed/` e o script
`scripts/repack-signed-installer.cjs` o coloca no lugar do sem
assinatura em `dist/` — regenerando o `.blockmap` e o `latest.yml` a
partir do arquivo assinado (o sha512 e o tamanho mudam com a assinatura,
então os metadados antigos deixariam o updater rejeitar a atualização).
Se qualquer um desses passos falhar, o workflow falha antes da
publicação: nada é lançado com metadados errados. O artefato final
`finfo-windows-installer-electron` passa a ser o `.exe` assinado.

**Para testar sem publicar:** `workflow_dispatch` com a SignPath
configurada assina e guarda o instalador assinado como artefato, sem
criar release (a publicação só acontece em tags `v*`).

## Workflow do GitHub

`.github/workflows/desktop-electron.yml` ("Desktop Electron (Windows .exe)"):
dispara por `workflow_dispatch` ou tag `v*`. Passos: checkout → Node 20 →
Bun → `bun install && bun run build` (raiz, compila o cliente) → `npm ci`
(aqui) → `npm run dist` → se a SignPath estiver configurada, envia o
instalador para assinatura e troca o `.exe` em `dist/` pelo assinado,
regenerando `latest.yml` + `.blockmap` → em tags, publica `.exe` +
`latest.yml` + `.blockmap` na Release → guarda o `.exe` como artefato
`finfo-windows-installer-electron` (assinado, quando a SignPath está
configurada; sem assinatura, quando não está).

## O que ainda falta (precisa de um Windows de verdade)

- [ ] Instalar o `.exe` (gerado no Actions ou o local verificado acima)
      num PC Windows e abrir o app
- [ ] Clicar num link `finfo://invite/FNF-...` e confirmar que abre o app
      na tela do convite (app fechado e app aberto)
- [ ] Login Google no `.exe`: clicar em "Continuar com o Google", entrar
      com a conta no navegador do sistema e confirmar que o app abre já
      logado (o login completo com conta real não foi testável no Linux)
- [ ] Confirmar voz (WebRTC/LiveKit) e Go Live dentro da janela Electron
- [ ] Testar uma atualização de ponta a ponta: instalar a 1.0.1, publicar
      uma 1.0.2 (tag) e confirmar que o app oferece, baixa e instala a
      atualização por Configurações → Atualizações
- [ ] Assinatura de código (SignPath): pedir o plano Foundation e
      configurar os secrets/variáveis (ver "Assinatura de código
      (SignPath)" acima); depois, confirmar numa release que o `.exe`
      sai assinado e que o updater continua oferecendo a atualização
