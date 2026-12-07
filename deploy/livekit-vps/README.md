# LiveKit SFU na VPS — setup do FinFo

Objetivo: rodar o servidor de vídeo (SFU) do FinFo numa VPS própria, igual ao Go Live do Discord.
VPS escolhida pelo Allef: **Hostinger KVM 2** (2 vCPU, 8 GB RAM, São Paulo, Ubuntu 24.04).

## 1. Criação da VPS (checklist para o Allef)

- Plano: **KVM 2**
- Localização: **São Paulo / Brasil**
- Sistema: **Ubuntu 24.04**
- Acesso: colar a chave pública SSH abaixo no campo de chave SSH da Hostinger
  (assim o Muse entra sem senha; a senha root nem precisa ser compartilhada)

Chave pública SSH do Muse:

```
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKbDxh3Zm23u7nRQuVgIWC/JbEV+YelBjLiVG2zFOZpX hatch
```

## 2. O que o Muse faz quando a VPS estiver pronta

1. Conectar por SSH com a chave acima.
2. Instalar Docker + abrir as portas no firewall:
   - `80/tcp` e `443/tcp` — site/TLS
   - `7880/tcp` — LiveKit (sinalização WebSocket)
   - `3478/tcp+udp` — TURN
   - `50000-60000/udp` — mídia WebRTC (RTP)
3. Subir o LiveKit com o `docker-compose.yml` deste diretório.
4. Gerar `LIVEKIT_API_KEY` e `LIVEKIT_API_SECRET` e anotar (sem commitar).
5. Configurar o domínio do vídeo (ex.: `live.finfo.rtsystems.app` se a RTCloud permitir,
   ou outro domínio/subdomínio apontado para o IP da VPS) e o TLS com Caddy/Let's Encrypt.
6. Colocar as variáveis na RTCloud e republicar o FinFo:
   - `LIVEKIT_URL=wss://<dominio-do-video>:7880`
   - `LIVEKIT_API_KEY=<chave>`
   - `LIVEKIT_API_SECRET=<segredo>`
7. Testar a transmissão ao vivo com 2 pessoas (espectador, PiP, tela cheia).

## 3. Arquivos

- `docker-compose.yml` — LiveKit + Caddy (TLS automático).
- `livekit.yaml` — configuração do LiveKit (chaves via variáveis de ambiente).
- `Caddyfile` — proxy reverso `wss` para o LiveKit.

## 4. Pendências

- [ ] VPS criada e IP informado
- [ ] Acesso SSH do Muse confirmado
- [ ] Domínio do vídeo definido e apontado para o IP da VPS
- [ ] LiveKit no ar e respondendo em `wss://<dominio>:7880`
- [ ] Variáveis na RTCloud + republicação do FinFo
- [ ] Teste ao vivo com 2 pessoas
