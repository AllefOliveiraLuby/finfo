# Atividade de exemplo — Jogo da Velha

Atividade mínima do FinFo (Fase 4): uma única página estática
(`index.html`, sem build) que carrega o FinFo Activity SDK e joga
Jogo da Velha contra um robô, mostrando o contexto do FinFo e
atualizando a presença do usuário.

## Como rodar

```bash
# 1. Sirva a página em qualquer lugar (exemplo local):
python3 -m http.server 8123 --directory examples/activity-counter
# (ou publique o index.html num host https qualquer)

# 2. No Portal do Desenvolvedor do FinFo (botão 🧑‍💻 Desenvolvedor),
#    crie uma aplicação e registre a atividade:
#    nome "Jogo da Velha", URL http://localhost:8123/index.html?finfo=http://127.0.0.1:3000
#    (em produção, a URL é https://... e o ?finfo= aponta para a origem
#    do seu FinFo, ex. https://finfo.rtsystems.app)

# 3. Instale o bot da aplicação num grupo (link de instalação no portal).

# 4. Numa sala do grupo, clique em 🎮 Atividades na barra de voz e
#    lance o "Jogo da Velha".
```

## O que ela demonstra

- `FinfoActivity.getContext()` — usuário, grupo, sala, estado de voz e
  a atividade lançada (mostrado no rodapé da página).
- `FinfoActivity.setActivity({ name, details, state })` — o placar vira
  a presença do usuário ("Jogando Jogo da Velha — Você 2 × 1 FinFo"),
  visível na lista de membros e no gateway (`PRESENCE_UPDATE`).
- `FinfoActivity.onEvent("closed", …)` — o host avisa quando o painel
  é fechado.

## Limite honesto

O jogo é **local**: cada usuário joga contra o robô no próprio
navegador. Dois usuários lançando a atividade veem jogos
independentes — não há estado partilhado entre jogadores. Estado
partilhado precisaria de um endpoint de estado da atividade, fora da
Fase 4 (ver docs/finfo-api.md §4.5).
