# Política de Privacidade — FinFo

**Versão:** 1.0 — primeira versão
**Vigência:** 7 de dezembro de 2026
**Controlador:** Allef Oliveira (responsável pelo FinFo)
**Encarregado de dados (DPO):** Allef Oliveira — allef.oliveira.silva@gmail.com

> Leia com calma: esta política explica, em linguagem simples, quais dados o FinFo coleta, para que cada dado serve, com quem ele é compartilhado e o que você pode fazer com os seus dados. O FinFo é um aplicativo de comunidades privadas (estilo Discord) para desktop (Electron) e web, com salas de texto e voz, transmissão de tela (Go Live), chat privado, amizades, trade e uma Loja de Powers com Coins.

## 1. Quem somos

O FinFo é operado por Allef Oliveira. O serviço é hospedado no Brasil, na RTCloud (finfo.rtsystems.app), e usa o LiveKit, rodando numa VPS Hostinger em São Paulo, para transmitir voz e tela. O FinFo **não vende dados, não exibe publicidade e não usa rastreadores de terceiros** (veja a seção 8).

Esta política vale para o aplicativo de desktop, para a versão web e para o login com o Google. Ao criar uma conta, você confirma que leu esta política e os Termos de Uso, e que tem **18 anos ou mais** (veja a seção 9).

## 2. O que coletamos

Coletamos apenas o necessário para o app funcionar. Não coletamos CPF, endereço, localização, dados de pagamento nem dados de saúde.

### 2.1 Dados da conta (você informa no cadastro)

| Dado | Para que serve |
|---|---|
| Nome de exibição, nome de usuário e e-mail | Identificar você, permitir login e contato sobre a conta |
| Senha | Só guardamos o **hash** da senha (veja a seção 10). Nunca guardamos a senha em texto claro. Contas criadas com o Google não têm senha no FinFo |
| Provedor de login (`password` ou `google`) e data de criação da conta | Saber como você entra e quando a conta foi criada |
| Flag "100 primeiros" (`powers_free`) | Saber se a sua conta está entre as 100 primeiras e tem todos os powers liberados de graça |

**Login com o Google:** se você entrar com o Google, o Google nos envia apenas o seu **nome e o seu e-mail verificado** (escopo `openid email profile`). Não recebemos a sua senha do Google nem a lista dos seus contatos. O e-mail precisa estar verificado pelo Google; sem isso, o login é recusado.

### 2.2 Perfil e personalização

| Dado | Para que serve |
|---|---|
| Foto ou GIF de avatar (`avatarUrl`) — arquivo de até 350 KB ou link de imagem | Mostrar a sua foto no app |
| Código do nick, texto de status, efeito do peão, tema (claro/escuro) e power equipado | Personalizar como o seu nome e o seu perfil aparecem |
| Coins e powers que você possui | Fazer a Loja de Powers e o trade funcionarem |

### 2.3 Conteúdo que você cria no app

| Dado | Para que serve |
|---|---|
| Mensagens em salas de texto e em chats privados (texto, imagens, respostas, edições, fixações, reações com emoji, powers usados na mensagem) | Mostrar a conversa para você e para os outros membros da sala ou do chat privado |
| Grupos que você cria ou dos quais participa, salas, tags (cargos) e membros | Fazer as comunidades funcionarem |
| Amizades (pedidos enviados e recebidos) e trades (parceiro, item, Coins oferecidos, status) | Fazer a lista de amigos e o trade seguro funcionarem |
| Participação em voz: em qual sala você está, se está mutado e se está transmitindo tela | Mostrar quem está na chamada e permitir a transmissão de tela |

**Voz e tela não são gravadas.** O áudio da chamada e o vídeo da transmissão de tela passam pelo servidor de mídia (LiveKit) ou direto entre os participantes (P2P, quando o LiveKit não está configurado), apenas enquanto a chamada acontece. O FinFo não grava, não transcreve e não guarda o conteúdo das chamadas.

### 2.4 Dados técnicos e de uso

| Dado | Para que serve |
|---|---|
| Token de sessão | Manter você logado. A sessão dura 30 dias contados do **último uso** e é renovada automaticamente quando faltam menos de 15 dias. Ao clicar em Sair, o token é apagado no servidor |
| Sinal de "digitando..." | Mostrar aos outros membros da sala que você está digitando. Some sozinho após cerca de 6 segundos sem digitar |
| Sinalização de voz (ofertas e respostas WebRTC trocadas para conectar a chamada) | Conectar a chamada de voz. É apagada quando você sai da sala ou o grupo é excluído |
| Pré-visualização de links: quando você envia um link no chat, o servidor busca o título da página (e a imagem de capa, se houver) para montar o cartão do link | Mostrar a prévia do link no chat |

**Não guardamos o seu endereço IP nem a sua localização no banco de dados do FinFo.** A hospedagem (RTCloud) pode registrar acessos nos próprios logs de infraestrutura, fora do nosso banco de dados.

### 2.5 O que fica só no seu aparelho (localStorage)

No seu computador ou navegador, o FinFo guarda apenas preferências locais e o token de sessão, por exemplo: microfone e fone escolhidos, volume por pessoa, sons de entrada e saída, redução de ruído, volume da tela compartilhada, tema e abas abertas, convite pendente e o token de sessão (`tracfe_session_token`). Esses dados **não são enviados a terceiros** e somem se você limpar os dados do app/navegador ou sair da conta. Não usamos cookies de rastreamento de terceiros. O único cookie que o FinFo usa é um cookie funcional, temporário e `HttpOnly`, com o código anti-fraude do login com o Google (`finfo_oauth_state`, válido por 10 minutos).

## 3. Para que usamos cada dado — e a base legal (LGPD)

| Finalidade | Dados usados | Base legal (LGPD) |
|---|---|---|
| Criar a conta, deixar você entrar e manter a sessão | Nome, usuário, e-mail, senha (hash), provedor, token de sessão | Execução do serviço (art. 7º, V) — sem isso o app não funciona |
| Mostrar o seu perfil, avatar, nick e personalização | Dados do perfil | Execução do serviço (art. 7º, V) |
| Entregar mensagens, salas, grupos, voz, tela, amigos e trade | Conteúdo e participação descritos na seção 2.3 | Execução do serviço (art. 7º, V) |
| Login com o Google | Nome e e-mail vindos do Google | Consentimento (art. 7º, I) — você escolhe entrar com o Google na tela do Google |
| Segurança: impedir invasão de conta, abuso e fraude; investigar incidentes | Hash de senha, sessões, registros de participação | Legítimo interesse (art. 7º, IX) e cumprimento de obrigação legal (art. 7º, II), quando aplicável |
| Atender pedidos seus (exportar dados, excluir conta, corrigir dados) | Dados da conta | Cumprimento de obrigação legal (art. 7º, II) — direitos do titular, art. 18 |

Não usamos os seus dados para publicidade, não fazemos perfilamento para vender nada e não tomamos decisões automatizadas que afetem você.

## 4. Com quem compartilhamos

Só compartilhamos dados com quem é indispensável para o serviço funcionar. **Ninguém recebe os seus dados para publicidade.**

| Com quem | O que vai para lá | Para quê |
|---|---|---|
| **Google** (Estados Unidos) | No login com o Google: o pedido de autenticação e a verificação do e-mail. O Google nos devolve nome e e-mail verificado | Autenticar você, se você escolher "Continuar com o Google" |
| **RTCloud** (Brasil) | Todos os dados do banco de dados do FinFo (contas, mensagens, grupos) e o tráfego do site/app | Hospedar o aplicativo e o banco de dados |
| **LiveKit / VPS Hostinger** (São Paulo, Brasil) | Áudio e vídeo da chamada e da transmissão de tela, enquanto duram; identidade e nome de exibição para entrar na sala de mídia | Transmitir voz e tela (Go Live). O LiveKit não grava as chamadas |
| **GitHub** | Nada de usuário — só o código-fonte do FinFo | Hospedar o código do aplicativo (repositório público) |
| **Aplicativos e bots de terceiros (Plataforma de Desenvolvedores)** | Só dentro dos grupos em que o bot foi instalado e com o seu consentimento na tela de autorização: o aplicativo pode ler e interagir conforme os escopos aprovados (por exemplo, ler mensagens do grupo) | Permitir bots e atividades criados por desenvolvedores. Você vê os escopos pedidos antes de autorizar e pode remover o bot do grupo a qualquer momento |

Fora esses casos, só compartilhamos dados se a lei exigir (por exemplo, ordem judicial). Nunca vendemos, alugamos ou trocamos dados pessoais.

### Transferência internacional

Quando você entra com o Google, há **transferência internacional de dados para os Estados Unidos** (o Google processa a autenticação lá). A transferência acontece só nesse momento, por sua escolha, e se apoia no seu consentimento e na execução do serviço (LGPD, art. 33). Todos os demais dados ficam no Brasil (RTCloud e VPS Hostinger em São Paulo).

## 5. Por quanto tempo guardamos (retenção)

| Dado | Prazo |
|---|---|
| Dados da conta (nome, usuário, e-mail, perfil, Coins, powers) | Enquanto a conta existir. Ao excluir a conta, são apagados (veja a seção 6) |
| Mensagens de salas e de chats privados | Até a exclusão da conta, a exclusão do grupo (pelo admin) ou a exclusão da mensagem por você (quando o app oferecer) |
| Sessões (tokens de login) | 30 dias desde o último uso; o token é apagado ao expirar ou ao clicar em Sair |
| "Digitando..." | Cerca de 6 segundos |
| Presença em voz e sinalização de voz | Só enquanto você está na sala; apagadas ao sair ou ao excluir o grupo |
| Token de acesso ao LiveKit (tela) | 6 horas |
| Código anti-fraude do login com o Google | 10 minutos |
| Dados de aplicativos de terceiros (códigos e tokens OAuth) | Código de autorização: 10 minutos; token de acesso: 1 hora; tokens de bot: até a remoção do bot |

Não mantemos cópias dos seus dados depois da exclusão da conta, exceto quando a lei exigir a guarda (por exemplo, para cumprir ordem judicial ou defender o FinFo em processo). Nesse caso, guardamos só o mínimo necessário, pelo prazo exigido, e informamos você quando a lei permitir.

## 6. Seus direitos (LGPD, art. 18) e como exercer

Você tem direito a: **confirmar** se tratamos dados seus; **acessar** os seus dados; **corrigir** dados incompletos ou errados; pedir **anonimização, bloqueio ou eliminação** de dados desnecessários ou tratados em desacordo com a lei; pedir a **portabilidade** dos seus dados para outro serviço; **revogar o consentimento** (por exemplo, parar de usar o login com o Google e passar a entrar com usuário e senha); e receber **informações sobre com quem compartilhamos** os seus dados (seção 4).

Como fazer, dentro do app:

- **Corrigir seus dados:** em **Configurações → Minha Conta**, altere o nome de exibição e o avatar. Para trocar a senha, use a opção de troca de senha em Minha Conta (contas do Google não têm senha no FinFo).
- **Acessar e exportar seus dados:** em **Configurações → Privacidade**, toque em **"Exportar meus dados"** para baixar uma cópia dos seus dados (conta, perfil, grupos, mensagens e trades).
- **Excluir sua conta:** em **Configurações → Privacidade**, toque em **"Excluir minha conta"** e confirme. A exclusão apaga a sua conta, o seu perfil, as suas sessões e as suas mensagens, e remove você dos grupos. Mensagens que você enviou em grupos de outras pessoas são apagadas junto com a conta. Essa ação não pode ser desfeita.
- **Revogar o login com o Google:** basta parar de usá-lo e entrar com usuário e senha (crie uma senha em Minha Conta, se a sua conta for só do Google). Para que o Google pare de compartilhar dados com o FinFo, remova o acesso do FinFo na sua Conta Google (Segurança → Acesso de terceiros).

> **Se o botão ainda não estiver visível na sua versão do app:** peça pelo e-mail do Encarregado (allef.oliveira.silva@gmail.com), informando o seu nome de usuário e o que você quer (exportar, corrigir ou excluir). Respondemos em até 15 dias.

Você também pode reclamar à **Autoridade Nacional de Proteção de Dados (ANPD)** se achar que os seus direitos não foram atendidos.

## 7. Crianças e adolescentes

O FinFo é **só para maiores de 18 anos**. Não coletamos dados de menores de 18 anos de propósito. Ao criar a conta, você declara que tem 18 anos ou mais. Se descobrirmos uma conta de menor de 18 anos, ela será encerrada e os dados apagados. Não pedimos consentimento dos pais porque o serviço não aceita menores.

## 8. O que o FinFo NÃO faz com os seus dados

- **Não vende dados** — nem os seus, nem os de ninguém.
- **Não exibe publicidade** e não compartilha dados com anunciantes.
- **Não usa rastreadores de terceiros** (sem pixels, sem analytics de terceiros, sem cookies de publicidade).
- **Não grava chamadas de voz nem transmissões de tela.**
- **Não lê o conteúdo das suas mensagens para publicidade** — as mensagens servem só para aparecer no chat, para os membros da sala ou do chat privado.

## 9. Encarregado de dados (DPO) e contato

**Encarregado:** Allef Oliveira
**E-mail:** allef.oliveira.silva@gmail.com

Fale com o Encarregado para exercer qualquer direito da seção 6, tirar dúvidas sobre esta política ou relatar um problema de privacidade. Se preferir, você também pode falar com o Encarregado pelo próprio FinFo, se já tiver contato com ele por lá.

## 10. Segurança

Protegemos os seus dados com:

- **Senha com hash e sal** (SHA-256 com sal aleatório): nem a nossa equipe vê a sua senha, e a senha nunca é guardada em texto claro.
- **Tráfego criptografado (HTTPS)** entre o app e o servidor, e conexão segura (WSS) com o servidor de mídia.
- **Tokens de sessão opacos** guardados no servidor, com expiração (30 dias desde o último uso) e invalidação ao sair.
- **Segredos de aplicativos de terceiros guardados só como hash** (SHA-256), nunca em texto claro.
- **Acesso por convite:** ninguém vê os seus grupos sem ser membro — só membros veem o grupo, as salas e as mensagens. O admin do grupo controla tags e pode remover membros e excluir o grupo.
- **Login com o Google com verificação de e-mail e código anti-fraude** (state em cookie `HttpOnly`).

Nenhum sistema é 100% seguro. Se houver um incidente que afete os seus dados (por exemplo, acesso indevido), vamos avaliar o risco, conter o problema e avisar você e a ANPD em prazo razoável, conforme a lei.

## 11. Mudanças nesta política

Podemos atualizar esta política quando o FinFo mudar (novas funções, novos parceiros, mudanças na lei). Quando houver mudança relevante, avisamos dentro do app e atualizamos o histórico abaixo. Continuar usando o FinFo depois da mudança significa que você concorda com a nova versão.

## Histórico de versões

| Versão | Data | O que mudou |
|---|---|---|
| 1.0 | 7 de dezembro de 2026 | Primeira versão da Política de Privacidade do FinFo. |
