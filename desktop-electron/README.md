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

Não há controles de janela na ponte: a v1 usa a barra de título nativa.
Links externos (fora do domínio do FinFo) abrem no navegador padrão.

## Deep links (`finfo://invite/<code>`)

O app registra o protocolo `finfo://` (só quando empacotado; em dev o
registro apontaria para o binário do Electron de desenvolvimento).

- **App fechado:** o SO abre o app com o link; a janela abre direto na rota
  de convite (`https://finfo.rtsystems.app/invite/<code>`).
- **App aberto:** o link foca a janela e navega para a rota de convite
  (segunda instância no Windows, evento `open-url` no macOS).
- **Mecanismo:** navegar para a rota é o principal — o cliente já lê
  `/invite/<code>` da URL e guarda o código em `localStorage` até o login.
  Além disso, o main envia o evento `finfo:deep-link` para o renderer
  (`window.finfo.onDeepLink`), para um futuro hook do cliente.

## Atualização automática

`electron-updater`, provedor GitHub (`AllefOliveiraLuby/finfo`). Quando o app
instalado abre, ele verifica a release mais recente e baixa/instala ao
fechar. O `latest.yml` vai junto na release (passo "Publicar na Release" do
workflow).

**Limitação conhecida — repo privado:** as Releases de um repo privado não
são baixáveis anonimamente. Enquanto o `finfo` for privado, o updater vai
falhar (log no console do main, sem travar o app). Opções, mesma decisão
pendente do Tauri: (a) deixar só as Releases públicas (o código continua
privado — não é o mesmo que abrir o repo); (b) não usar o updater e avisar
os usuários para baixar o novo `.exe` manualmente. Não há chave de
assinatura do updater na v1 — o electron-updater com provedor GitHub não
exige uma.

**SmartScreen:** o `.exe` **não é assinado** na v1. Na primeira instalação o
Windows mostra "Editor desconhecido" — clicar em "Mais informações →
Executar mesmo assim". Para sumir com o aviso é preciso um certificado de
assinatura de código (pago) e os secrets `WINDOWS_CERTIFICATE` /
`WINDOWS_CERTIFICATE_PASSWORD` (mesmo ponto pendente do Tauri).

## Workflow do GitHub

`.github/workflows/desktop-electron.yml` ("Desktop Electron (Windows .exe)"):
dispara por `workflow_dispatch` ou tag `v*`. Passos: checkout → Node 20 →
Bun → `bun install && bun run build` (raiz, compila o cliente) → `npm ci`
(aqui) → `npm run dist` → em tags, publica `.exe` + `latest.yml` +
`.blockmap` na Release → guarda o `.exe` como artefato
`finfo-windows-installer-electron`.

## O que ainda falta (precisa de um Windows de verdade)

- [ ] Instalar o `.exe` (gerado no Actions ou o local verificado acima)
      num PC Windows e abrir o app
- [ ] Clicar num link `finfo://invite/FNF-...` e confirmar que abre o app
      na tela do convite (app fechado e app aberto)
- [ ] Confirmar voz (WebRTC/LiveKit) e Go Live dentro da janela Electron
- [ ] Decidir o updater (releases públicas vs. manual) e testar uma
      atualização de versão
- [ ] (Opcional) Certificado de assinatura de código para o SmartScreen
