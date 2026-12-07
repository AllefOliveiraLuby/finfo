# LiveKit SFU na VPS — setup do FinFo

Objetivo: rodar o servidor de vídeo (SFU) do FinFo numa VPS própria, igual ao Go Live do Discord.
VPS escolhida pelo Allef: **Hostinger KVM 2** (2 vCPU, 8 GB RAM, 100 GB, Brasil – Campinas, Ubuntu 26.04 LTS).
IP: **189.12.108.202**, hostname: **srv2249740.hstgr.cloud**, usuário SSH: **root**.

## 1. Criação da VPS (checklist para o Allef)

- Plano: **KVM 2**
- Localização: **Campinas / Brasil**
- Sistema: **Ubuntu 26.04 LTS**
- Acesso: colar a chave pública SSH abaixo no campo de chave SSH da Hostinger
  (assim o Muse entra sem senha; a senha root nem precisa ser compartilhada)

Chave pública SSH do Muse:

```
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKbDxh3Zm23u7nRQuVgIWC/JbEV+YelBjLiVG2zFOZpX hatch
```

## 2. Instalação automática — install.sh (caminho atual)

O SSH direto da máquina do Muse para a VPS está **bloqueado pelo proxy de saída** dela
(o CONNECT para a porta 22 dá timeout e o TCP direto é resetado), mesmo com o SSH
liberado nas permissões do Muse. Por isso a instalação é feita pelo Allef, colando
**um comando** no terminal web da Hostinger (VPS → terminal, como root):

```bash
curl -sSL https://raw.githubusercontent.com/AllefOliveiraLuby/finfo/main/deploy/livekit-vps/install.sh | sudo bash
```

O `install.sh` faz tudo sozinho, em pt-BR, e pode rodar de novo sem apagar as chaves:

1. Instala Docker (repositório oficial para o Ubuntu 26.04; se não houver release,
   usa o pacote `docker.io` do Ubuntu) + `ufw`, `curl`, `openssl`, `dig`.
2. Abre o firewall: `22/tcp` primeiro (para nunca travar o SSH), depois `80/tcp`,
   `443/tcp`, `7880/tcp`, `3478/tcp+udp`, `50000-50100/udp`.
3. Define o domínio do vídeo: tenta o hostname da VPS (`srv2249740.hstgr.cloud`)
   **só se ele resolver para o IP da VPS**; sem domínio confirmado, ele para e
   explica que é preciso criar um subdomínio apontado para o IP — não sobe o
   Caddy com domínio errado.
4. Baixa `docker-compose.yml`, `livekit.yaml` e `Caddyfile` deste diretório para
   `/opt/finfo-livekit` e gera `LIVEKIT_API_KEY`/`LIVEKIT_API_SECRET` em `.env`
   (permissão 600, só na VPS; nunca sobrescreve as chaves numa segunda execução).
5. Sobe LiveKit + Caddy e verifica: containers rodando, LiveKit na porta 7880
   e TLS válido no domínio.
6. Imprime o resumo final: domínio, `LIVEKIT_URL=wss://<domínio>:7880`, as chaves
   e os próximos passos (colocar as 3 variáveis na RTCloud e republicar o FinFo).

Com domínio próprio (opcional):

```bash
curl -sSL https://raw.githubusercontent.com/AllefOliveiraLuby/finfo/main/deploy/livekit-vps/install.sh | sudo bash -s live.exemplo.com
```

## 3. O que o Muse faz quando a VPS estiver pronta

1. ~~Conectar por SSH com a chave acima.~~ — bloqueado (ver seção 2); a instalação
   é feita pelo `install.sh` no terminal web da Hostinger.
2. Instalar Docker + abrir as portas no firewall:
   - `80/tcp` e `443/tcp` — site/TLS
   - `7880/tcp` — LiveKit (sinalização WebSocket)
   - `3478/tcp+udp` — TURN
   - `50000-50100/udp` — mídia WebRTC (RTP). Faixa curta de propósito: mapear
     10 mil portas (50000–60000) faz o Docker travar por ~10 minutos programando
     regras de firewall e o `up` falha sem o container nem iniciar (foi o que
     aconteceu na primeira tentativa, 2026-12-07); 101 portas bastam para o uso
     do FinFo.
3. Subir o LiveKit com o `docker-compose.yml` deste diretório.
4. Gerar `LIVEKIT_API_KEY` e `LIVEKIT_API_SECRET` e anotar (sem commitar).
5. Configurar o domínio do vídeo (ex.: `live.finfo.rtsystems.app` se a RTCloud permitir,
   ou outro domínio/subdomínio apontado para o IP da VPS) e o TLS com Caddy/Let's Encrypt.
6. Colocar as variáveis na RTCloud e republicar o FinFo:
   - `LIVEKIT_URL=wss://<dominio-do-video>:7880`
   - `LIVEKIT_API_KEY=<chave>`
   - `LIVEKIT_API_SECRET=<segredo>`
7. Testar a transmissão ao vivo com 2 pessoas (espectador, PiP, tela cheia).

## 4. Arquivos

- `install.sh` — instalador automático (ver seção 2).
- `docker-compose.yml` — LiveKit + Caddy (TLS automático).
- `livekit.yaml` — configuração do LiveKit (chaves via variáveis de ambiente).
- `Caddyfile` — proxy reverso `wss` para o LiveKit.

## 5. Pendências

- [x] VPS criada e IP informado (189.12.108.202)
- [ ] Acesso SSH do Muse confirmado — bloqueado pelo proxy de saída; instalação via `install.sh` (seção 2)
- [ ] Domínio do vídeo definido e apontado para o IP da VPS
- [ ] LiveKit no ar e respondendo em `wss://<dominio>:7880`
- [ ] Variáveis na RTCloud + republicação do FinFo
- [ ] Teste ao vivo com 2 pessoas
