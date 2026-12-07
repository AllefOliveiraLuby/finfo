# FinFo desktop — app instalável para Windows (Tauri 2)

O app é uma janela nativa (Tauri 2, WebView2) que carrega o FinFo hospedado
na RTCloud. Não embute Chromium: é leve (o instalador tem poucos MB além do
runtime do sistema) e abre direto no app, sem navegador. Voz (WebRTC) e
tela (Go Live via SFU LiveKit) usam o WebView2 — igual ao Chrome/Edge.

## Gerar o instalador (.exe)

Num PC Windows (ou via GitHub Actions, abaixo):

```powershell
# 1. Instalar o Rust: https://rustup.rs (marque "Desktop development with C++" no Visual Studio Build Tools, que o instalador do Rust pede)
# 2. Instalar a CLI do Tauri:
cargo install tauri-cli --version "^2"
# 3. Na pasta finfo-standalone:
./desktop/build.sh https://finfo.rtsystems.app
```

Saída: `desktop/src-tauri/target/release/bundle/nsis/FinFo_1.0.0_x64-setup.exe`
(instalador NSIS, x64). O ícone é `desktop/src-tauri/icons/icon.png` /
`icon.ico` (gerados a partir do `icon.webp` do FinFo).

A URL do servidor fica em `desktop/src-tauri/tauri.conf.json` >
`app.windows[0].url`. Para trocar de servidor depois, rode o `build.sh`
com a nova URL e gere outro instalador — ou, no futuro, use a atualização
automática abaixo.

## Atualização automática (GitHub Releases)

O app tem o plugin `tauri-plugin-updater` configurado em
`tauri.conf.json > plugins.updater`, apontando para:

```
https://github.com/AllefOliveiraLuby/finfo/releases/latest/download/latest.json
```

Para ligar de verdade, falta:

1. **Gerar o par de chaves do updater** (num PC com a CLI do Tauri):
   `cargo tauri signer generate --write-keys ~/.tauri/finfo.key`
2. **Colar a chave pública** em `tauri.conf.json > plugins.updater.pubkey`.
3. **Guardar a chave privada** como secret `TAURI_SIGNING_PRIVATE_KEY` no
   repositório (e a senha, se houver, em `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`).
4. O workflow `.github/workflows/desktop-release.yml` já assina o
   instalador e publica o `latest.json` em cada release.

**Atenção:** o repositório sugerido é **privado**. As Releases do GitHub de
um repo privado não são baixáveis anonimamente — o updater do app
instalado não conseguiria baixar a atualização sem um token. Opções: (a)
deixar só as Releases públicas (o código continua privado — não é o mesmo
que deixar o repo público); (b) não usar o updater por enquanto e avisar
os usuários para baixar o novo `.exe` manualmente. Decisão pendente.

## Assinatura do instalador (SmartScreen)

O `.exe` gerado **não é assinado por uma autoridade**: no primeiro uso, o
Windows SmartScreen mostra "O Windows protegeu o PC" / "Editor
desconhecido" e o usuário precisa clicar em "Mais informações → Executar
mesmo assim". Para sumir com esse aviso é preciso um **certificado de
assinatura de código** (pago, ~US$ 200–400/ano, ex.: SSL.com, DigiCert) e
assinar o instalador no workflow (secrets `WINDOWS_CERTIFICATE` /
`WINDOWS_CERTIFICATE_PASSWORD`). Sem ele, o app funciona — só o aviso
aparece. Pendente: comprar o certificado (decisão pendente).

## O que NÃO foi feito aqui

- O `.exe` **não foi gerado nesta máquina**: não há toolchain Rust
  (`cargo`/`rustc`) neste ambiente Linux, e o instalador é Windows. A
  estrutura está pronta (config, `Cargo.toml`, `main.rs`, ícones, workflow)
  e o `build.sh` foi escrito para rodar no Windows ou no Actions.
- O `icon.icns` (macOS) não foi gerado — o alvo por enquanto é só Windows.
  Rode `cargo tauri icon icons/icon.png` num PC com a CLI para gerar todos
  os tamanhos, se precisar.
- Não há build para macOS/Linux neste momento (só Windows, como pedido).

## Captura de tela no app

Ver `docs/go-live-sfu.md`: o seletor nativo do Windows (tela/janela/aba)
abre pelo WebView2, o áudio do sistema vem junto, e a transmissão vai pelo
SFU LiveKit quando configurado (ou P2P, se não). Sem injeção de DLL em
jogos — diferente do Discord, o FinFo não tem overlay nem detecção de jogo.
