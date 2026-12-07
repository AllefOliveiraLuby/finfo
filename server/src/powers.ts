// FinFo Powers catalog — modeled on the xat powers validated on the official
// xat wiki (https://wiki.xat.com/powers and the individual power pages).
// Prices are FinFo Coins prices for this app (xat's own store prices fluctuate
// and are not copied). Combination rules (Hat codes, Nameglow/Namecolor/
// Namegrad/Namewave codes, smiley # modifiers, Blast levels and the Super
// collections) follow the wiki's documented syntax.

export type PowerDef = {
  id: string;
  name: string;
  price: number;
  icon: string;
  desc: string;
  previewClass: string;
  category: string;
  limited: boolean;
  requires: string[];
  combo: string;
};

type Raw = [string, string, number, string, string, string, boolean, string[], string, string?];

const RAW: Raw[] = [
  // ---- Magias originais do FinFo (legado do protótipo) ----
  ["neon", "Magia Nick Neon", 450, "🌈", "Deixa seu nome com gradiente animado no chat e na lista de membros.", "Magias FinFo", false, [], "Equipe para aplicar o gradiente animado ao seu nome.", "magic-neon"],
  ["gold", "Magia Aura Dourada", 700, "👑", "Brilho dourado exclusivo no nome e destaque nas salas privadas.", "Magias FinFo", false, [], "Equipe para aplicar a aura dourada ao seu nome.", "magic-gold"],
  ["crimson", "Magia Rubi Carmesim", 500, "🔥", "Texto e nick com brilho rubi intenso.", "Magias FinFo", false, [], "Equipe para aplicar o brilho rubi ao seu nome.", "magic-crimson"],
  ["emerald", "Magia Esmeralda", 500, "💎", "Aura esmeralda cristalina em todas as mensagens.", "Magias FinFo", false, [], "Equipe para aplicar a aura esmeralda ao seu nome.", "magic-emerald"],
  ["voicehd", "Magia Voz & Tela HD", 850, "🎙️", "Prioridade de transmissão de tela e destaque visual na chamada de voz.", "Magias FinFo", false, [], "Equipe para destacar você nas chamadas de voz e tela.", "magic-neon"],
  ["dragon", "Magia Peão Dragão", 1100, "🐉", "Substitui seu peão padrão por um emblema lendário de dragão.", "Magias FinFo", false, [], "Equipe para usar o peão de dragão.", "magic-gold"],

  // ---- Nome e Status ----
  ["nameglow", "Nameglow", 600, "✨", "Brilho neon no seu nome de exibição (verde padrão). ATENÇÃO, igual ao xat: o Nameglow NÃO tem smilie de chat — (nameglow) é só o ícone do power na loja; o efeito de verdade é o código (glow) DENTRO do nome.", "Nome e Status", false, [], "No nome: (glow) = brilho verde; (glow#r) vermelho (exige Red); (glow#FFFFFF) branco; (glow#rb) rosa (mistura r+b). É a base de Namecolor, Namegrad, Namewave, Nameflag e Jewel.", "magic-neon"],
  ["namecolor", "Namecolor", 1200, "🎨", "Colore o texto do seu nome de exibição. Power épico do xat.", "Nome e Status", false, ["nameglow"], "Código (glow#GLOW#TEXTO) no nome: o 1º parâmetro é o brilho, o 2º é o texto. (glow#000001#ff0000) = texto vermelho com glow preto; (glow#0#00bfff) = azul-celeste SEM glow (#0 remove o brilho); (glow#w#6b1110) = glow branco + texto vinho. Exige Nameglow.", "magic-gold"],
  ["namegrad", "Namegrad", 2000, "🌈", "Gradiente (degradê) de até 15 cores no nome, com giro e onda.", "Nome e Status", true, ["nameglow", "namecolor"], "(glow#GLOW#grad#COR1#COR2…#rNN#oN#fN). Com menos de 2 cores o xat usa o arco-íris padrão; (glow#0#grad) = arco-íris sem glow. #rNN = ângulo (padrão r45); ex. real dourado: (glow#000001#grad#b45f04#fefeb4#fefeb4#r90#o2). Exige Namecolor + Nameglow.", "magic-neon"],
  ["namewave", "Namewave", 1800, "🌊", "Anima o Namegrad: o gradiente desliza pelo nome como uma onda, da direita para a esquerda. Liga só por possuir o power.", "Nome e Status", true, ["nameglow", "namecolor", "namegrad"], "#o1 = onda normal; #o2 = mais rápida; #o3 = bem mais rápida e larga; #o0 = nick estático sem desativar o power. #f1 = 1s, #f3 = 2s, #f4 = 4s por ciclo (f2 NÃO existe, o xat ignora). Com Namewave o ângulo #r é cortado para −45°…+45°. Traz os hats (hat#hN) e (hat#hW).", "magic-neon"],
  ["nameflag", "Nameflag", 2200, "🏳️", "A bandeira de um país vira a textura do seu nome, girando por padrão. Power ÉPICO do xat (ID 397).", "Nome e Status", true, ["nameglow", "namecolor"], "(glow#GLOW#flag#xx) — xx = código do país com 2 letras (br, gb, au, so…). Variáveis: #r girar, #e girar com expansão, #d sentido horário, #c1/#c3/#c4 ciclo, #g1/#g3/#g4 crescimento, #f1/#f3/#f4 velocidade, #u de cima para baixo. Ex.: (glow#010101#flag#br#d#g2) Brasil com glow preto; (glow#ffffff#flag#lc#f2) Santa Lúcia. Nomes inteiros sem código: Aland, Basque, Catalonia, DPR, Guernsey, Isleofman, Jersey, NFL, Paw, Rbw, Redcross, Scotland, Wales, x. Exige Namecolor + Nameglow.", ""],
  ["ruby", "Ruby (Jewel)", 2400, "💎", "Em vez de cor chapada, preenche as letras do nome com uma textura de GEMA facetada que gira e brilha (efeito jewel). Também dá o pawn rubi e os smilies (ruby) (giveruby) (rubycrystal) (rubyfall) (rubyflag) (rubyring) (rubyb). Power LIMITADO do xat.", "Nome e Status", true, ["nameglow", "namecolor"], "(glow#GLOW#jewel#COR#efeitos): (glow#0#jewel#ffffff) gema branca; (glow#0#jewel#81B3C2#r145) gema azul girada 145°. Variáveis iguais às do Nameflag: #r girar, #e girar com pulso, #u fixa de cima para baixo, #d reverso, #f1/#f2/#f4 velocidade, #g1/#g3/#g4 crescimento, #c1/#c3 ciclo; várias cores no mesmo código: (glow#0#jewel#ff0000#ffff00). Sem EveryPower o xat limita o canal verde da gema. Exige Namecolor + Nameglow.", "magic-crimson"],
  ["status", "Status", 350, "💬", "Mostra uma mensagem de status abaixo do seu nome na lista de usuários (ID 54 do xat).", "Nome e Status", false, [], "No xat define-se com $status=TEXTO no chat; no FinFo, escreva o status no Estúdio de Nick — ele aparece sob o seu nome."],
  ["statusglow", "Statusglow", 500, "💡", "Adiciona um brilho (glow) ao seu status. Exige o power Status; glow padrão verde.", "Nome e Status", false, ["status"], "Sintaxe do xat: $status=TEXTO#GLOW#COR — ex. real: $status=(Frase Status)#B45f04#FEFCB4 (status dourado). No FinFo, escolha a cor do brilho no Estúdio de Nick.", "magic-gold"],
  ["statuscolor", "Statuscolor", 800, "🎨", "Colore o TEXTO do seu status. Exige Status + Statusglow + powers de cor, igual ao xat (ID 297).", "Nome e Status", false, ["status", "statusglow"], "Usa a mesma sintaxe #GLOW#COR depois do texto: $status=Meu texto#000001#ffffff = texto branco com glow preto. No FinFo, escolha glow e cor do texto no Estúdio de Nick.", ""],
  ["statusfx", "Statusfx", 1600, "🎬", "Efeitos de texto ANIMADO no status (ID 623 do xat, ÉPICO, LIMITADO): rolar, quicar, piscar, sacudir, digitar, onda… No xat, 4 unidades desbloqueiam os 13 efeitos e a velocidade (1–6) se ajusta em Settings > Powers.", "Nome e Status", true, ["status"], "1 unidade: Scroll Left/Right/Up/Down. 2: Bounce, Fade-Out, Shake, Translucent. 3: Flip, Slide Down/Right, Typing. 4: Wave. Scroll Up/Down, Fade-Out e Typing permitem um SEGUNDO status alternável. No FinFo, escolha o efeito e a velocidade no Estúdio de Nick.", ""],

  // ---- Peão e Chapéu ----
  ["hat", "Hat", 400, "🎩", "Adiciona itens e chapéus especiais ao seu peão, ou troca o peão inteiro.", "Peão e Chapéu", false, [], "(hat#CODE) no nome. Códigos padrão: a, b, e, f, g, p, r, t, u, w, x. Cor: (hat#r#ff0000). Combine trocando o h: (hat#tc), (hat#x#slimefx). O Hat também veste smilies no chat: (six#hat) e (smile#hat) põem o chapéu NA CABEÇA do smilie.", ""],
  ["hats", "Hats", 900, "🕶️", "Adiciona 9 chapéus extras: óculos de sol, coroa, pirata, e mais.", "Peão e Chapéu", true, ["hat"], "Códigos: (hat#S) óculos, (hat#C) coroa, (hat#P) pirata, (hat#W) chapéu de menina, (hat#H) palha, (hat#O) cowboy, (hat#G) formatura, (hat#F) chew, (hat#J) bobo da corte. Exige Hat.", ""],
  ["blueman", "Blueman", 300, "🔵", "Deixa seu peão azul escuro, com aura animada.", "Peão e Chapéu", false, [], "Peão azul ativo como visitante/membro; com Flashrank vale para outros cargos.", ""],
  ["pink", "Pink", 250, "🌸", "Deixa seu peão de visitante/membro rosa, com aura animada.", "Peão e Chapéu", false, [], "Peão rosa ativo; com Flashrank vale para outros cargos.", ""],
  ["purple", "Purple", 350, "🟣", "Deixa seu peão roxo com aura pulsante animada, smilies do tema e um hug temático.", "Peão e Chapéu", false, [], "Peão roxo ativo ao equipar.", ""],
  ["goldpawn", "Gold", 1500, "🥇", "Peão dourado com aura brilhante animada e smilies bônus. Power limitado do xat.", "Peão e Chapéu", true, [], "Peão dourado ativo ao equipar.", "magic-gold"],
  ["flashrank", "Flashrank", 500, "⚡", "Faz seu peão alternar (fade) entre o power de peão usado e o seu cargo no chat.", "Peão e Chapéu", false, [], "Combine com qualquer power de peão (Pink, Blueman, Gold, EveryPower) para o efeito fade por cargo.", ""],
  ["topman", "Topman", 200, "⬆️", "Sua posição na lista de visitantes aparece mais alta.", "Peão e Chapéu", false, [], "Efeito automático ao possuir o power.", ""],
  ["subhide", "Subhide", 200, "🌑", "A estrela/coração/cruz do seu peão fica preta, mantendo os recursos de assinante.", "Peão e Chapéu", false, [], "Efeito automático ao possuir o power.", ""],
  ["reghide", "Reghide", 200, "👻", "Remove totalmente a estrela, coração ou cruz do seu peão.", "Peão e Chapéu", false, [], "Efeito automático ao possuir o power.", ""],

  // ---- Smilies: cor e forma (modificadores #) ----
  ["red", "Red", 150, "🔴", "Colore qualquer smilie amarelo de vermelho.", "Smilies: Cor e Forma", false, [], "Adicione #r ao código do smilie: (smile#r). Também colore Nameglow/Namecolor.", "magic-crimson"],
  ["green", "Green", 150, "🟢", "Colore qualquer smilie amarelo de verde.", "Smilies: Cor e Forma", false, [], "Adicione #g ao código do smilie: (smile#g).", "magic-emerald"],
  ["blue", "Blue", 150, "🔵", "Colore qualquer smilie amarelo de azul.", "Smilies: Cor e Forma", false, [], "Adicione #b ao código do smilie: (smile#b).", ""],
  ["light", "Light", 200, "⚪", "Deixa qualquer smilie amarelo branco, cinza ou preto.", "Smilies: Cor e Forma", false, [], "#--- clareia e #+++ escurece o smilie: (smile#---).", ""],
  ["heart", "Heart", 300, "❤️", "Troca o fundo de qualquer smilie amarelo por um coração.", "Smilies: Cor e Forma", true, [], "Adicione #h ao código do smilie: (smile#h).", "magic-crimson"],
  ["square", "Square", 200, "🟦", "Dá forma de quadrado ciano a qualquer smilie amarelo.", "Smilies: Cor e Forma", false, [], "Adicione #s ao código do smilie: (smile#s).", ""],
  ["cycle", "Cycle", 250, "🌈", "Dá um ciclo de cores arco-íris ANIMADO a qualquer smilie amarelo: as cores giram sem parar no chat.", "Smilies: Cor e Forma", false, [], "Use como camada de fundo no chat: (smile#cycle) põe o arco-íris atrás do smilie.", "magic-neon"],
  ["hexagon", "Hexagon", 200, "⬡", "Dá forma de hexágono rosa a qualquer smilie amarelo.", "Smilies: Cor e Forma", false, [], "Use como camada de fundo no chat: (smile#hexagon).", ""],
  ["clear", "Clear", 300, "🫧", "Dá fundo transparente (clear) a qualquer smilie amarelo.", "Smilies: Cor e Forma", true, [], "Use como camada de fundo no chat: (smile#clear).", ""],
  ["octogram", "Octogram", 200, "✳️", "Dá forma de octograma verde-claro a qualquer smilie amarelo.", "Smilies: Cor e Forma", false, [], "Adicione #o ao código do smilie: (smile#o).", "magic-emerald"],
  ["diamond", "Diamond", 300, "💠", "Dá forma de diamante roxo a qualquer smilie amarelo.", "Smilies: Cor e Forma", true, [], "Adicione #d ao código do smilie: (smile#d).", ""],
  ["fade", "Fade", 300, "👻", "Dá efeito fantasma (fade) a qualquer smilie amarelo.", "Smilies: Cor e Forma", true, [], "Adicione #f ao código do smilie: (smile#f).", ""],
  ["six", "Six", 350, "😈", "Transforma seus smilies amarelos em diabinhos.", "Smilies: Cor e Forma", true, [], "O Six é um rosto: use (six) sozinho ou como camada de rosto — (d#six) transforma o rosto no diabinho. E ele veste camadas: (six#hat) põe o chapéu do Hat NA CABEÇA do Six, (six#flame#pulsefxback) põe chama e FX atrás dele.", "magic-crimson"],
  ["mirror", "Mirror", 150, "🪞", "Espelha quase qualquer smilie da esquerda para a direita.", "Smilies: Cor e Forma", false, [], "Adicione #m ao código do smilie: (smile#m).", ""],
  ["invert", "Invert", 150, "🙃", "Vira quase qualquer smilie de cabeça para baixo.", "Smilies: Cor e Forma", false, [], "Adicione #i ao código do smilie: (smile#i).", ""],

  // ---- Smilies de combinação (base, mãos, cabelo, fantasia, texto) ----
  ["stick", "Stick", 350, "🕴️", "O bonequinho Stick: a base mais combinável do xat — recebe FX, Num, backs e camadas de quase todos os powers.", "Smilies: Combinação", false, [], "Ex. reais: (stick#magicfx#r#magicfx#000001#f#angel#000001#burningheart#000001#num#numM#r#) e (stick#num#numM#ffffff#magicfx#912CEE#ff00ff#EE00EE).", ""],
  ["angel", "Angel", 400, "😇", "Asas, auréola e nuvens: camada de TOPO (vai por cima do rosto) e smilie próprio.", "Smilies: Combinação", false, [], "Ex.: (angel#angel#halo#cloud#pray); (cry2#r#six) mistura Angel e Six. Como camada: (smile#angel) põe asas e auréola sobre o rosto.", ""],
  ["hands", "Hands", 400, "🙌", "Mãos para os smilies: a camada de mãos vai POR CIMA do rosto. Para pintar a mão de cor diferente da face, repete-se o nome do smilie.", "Smilies: Combinação", false, [], "Variáveis: both (as duas), left, right, flip, still, wrist, same, forehead, sfeet (pés). Ex. do guia oficial: (hehe#r#hehe#b) = rosto vermelho + MÃO azul; (d#thumbsup#wrist).", ""],
  ["hairm", "Hairm", 350, "💇‍♂️", "Cabelos masculinos como camada de topo dos smilies.", "Smilies: Combinação", false, [], "Ex.: (um#c#hairm#000001#emo#000001#dhat#AC58FA#ffffff#glitterfx#AC58FA#rockon#left#wrist).", ""],
  ["hairf", "Hairf", 350, "💇‍♀️", "Cabelos femininos como camada de topo dos smilies.", "Smilies: Combinação", false, [], "Ex.: (bby#hairf2#valentine#card#pulsefx#ffffff); (look#c#hairf2#ffaaff#igirl#ff99ff#stressing#ff99ff).", ""],
  ["hair2f", "Hair2f", 400, "👱‍♀️", "Mais cabelos femininos (série hair2f1–7) como camada de topo.", "Smilies: Combinação", false, [], "Ex.: (hair2f5#hair2f4#ffffcc#angel#ffffcc#costumes#61380b); (blush#c#hair2f7#fa5882#angel#fa5882#costumes#blush).", ""],
  ["costumes", "Costumes", 400, "🎭", "Fantasias que vestem o smilie por cima do rosto.", "Smilies: Combinação", false, [], "Ex.: (confused#jester) palhaço; (confused#cb#g) palhaço colorido.", ""],
  ["num", "Num", 350, "🔢", "Escreve até 3 letras/números DENTRO do smilie.", "Smilies: Combinação", false, [], "Posições: #numM (meio), #numi (embaixo), #nums (em cima). Ex.: (stick#num#numM#ffffff#magicfx#912CEE#ff00ff#EE00EE); (noface#num#num8); (l#num#numi?u).", ""],
  ["burningheart", "Burningheart", 450, "💘", "Chama decorativa ATRÁS do smilie (camada behind).", "Smilies: Combinação", false, [], "Ex. do guia oficial: (d#burningheart). Combo longo: (loving#+++#burningheart#++++++#vrain#+++#nuclear#ffffffff#angel#+++).", "magic-crimson"],
  ["dood", "Dood", 300, "✏️", "Smilies desenhados à mão (estilo doodle).", "Smilies: Combinação", false, [], "Smilies temáticos do pacote.", ""],
  ["invisible", "Invisible", 300, "🫥", "Smilie invisível: só aparecem as camadas combinadas sobre ele.", "Smilies: Combinação", false, [], "Ex. real: (invisible#000001#pray#ffffff#angel#ff0000#ff00ff#halo#nuclear#ffffff).", ""],
  ["ttth", "Ttth", 450, "💋", "Beijo gigante com /t no chat + opção de ignorar o usuário.", "Smilies: Combinação", false, [], "Digite /t no chat para o beijo gigante.", ""],
  ["count", "Count", 350, "🔟", "Contagem regressiva nos smilies.", "Smilies: Combinação", false, [], "Smilies temáticos do pacote.", ""],
  ["hush", "Hush", 300, "🤫", "Silencia o chat para todos por alguns segundos (até 60s, conforme o cargo).", "Moderação", false, [], "Use no chat principal para uma pausa rápida.", ""],
  ["single", "Single", 350, "💔", "Chapéu de coração partido no peão: (hat#z).", "Peão e Chapéu", false, ["hat"], "Use (hat#z) no nome com o Hat ativo.", "magic-crimson"],
  ["silly", "Silly", 400, "🤪", "Smilies bobos: (silly) (bonk) (burp) (crazy2) (dopey) (impact) (irked) (itchy) (mischief2) (nose) (raspberry) (rolleye) (spit) (string).", "Pacotes Temáticos", false, [], "Smilies temáticos do pacote.", ""],
  ["shocker", "Shocker", 450, "😱", "Smilies de choque: (duck) (electrocute) (eyepop) (flamed) (lookaround) (scream) (wow) (dazed) (hazey) (drool) (footmouth) (mindblow) (misspeak) (relieved) (uvula) (arc).", "Pacotes Temáticos", false, [], "Smilies temáticos do pacote.", ""],
  ["angry", "Angry", 400, "😠", "Smilies de raiva.", "Pacotes Temáticos", false, [], "Smilies temáticos do pacote.", "magic-crimson"],
  ["ugly", "Ugly", 400, "👹", "Smilies feios de propósito.", "Pacotes Temáticos", false, [], "Smilies temáticos do pacote.", ""],
  ["gkbear", "Gkbear", 600, "🐻", "Smilies kaoani de urso para o seu grupo (power de grupo).", "Grupo", false, [], "Atribua ao grupo para liberar os smilies a todos.", ""],
  ["gkpanda", "Gkpanda", 600, "🐼", "Smilies kaoani de panda para o seu grupo (power de grupo).", "Grupo", false, [], "Atribua ao grupo para liberar os smilies a todos.", ""],

  // ---- Avatar e Privacidade ----
  // Animate: desde a 1.0.2 o GIF animado de avatar é gratuito para todos e
  // a "tira de imagens" descrita antes nunca foi implementada — o power
  // fica na loja como item de coleção, sem efeito funcional.
  ["animate", "Animate", 400, "🎞️", "Item de coleção: o GIF animado de avatar agora é gratuito para todos, sem precisar deste power.", "Avatar e Privacidade", false, [], "Sem efeito funcional — o avatar com GIF já é liberado para todo mundo.", ""],
  ["shuffle", "Shuffle", 350, "🔀", "Cria uma tira de imagens para o avatar; uma aparece aleatoriamente a cada mensagem.", "Avatar e Privacidade", false, [], "Monte a tira de imagens; a cada mensagem uma é sorteada.", ""],
  ["zoom", "Zoom", 200, "🔍", "Amplia o avatar ao passar o mouse, para você e para os outros.", "Avatar e Privacidade", false, [], "Com o Zoom ativo, passe o mouse (ou toque) sobre qualquer peão/avatar no chat, na lista de membros ou no PV para ver a versão ampliada em um cartão flutuante.", ""],
  ["nofollow", "Nofollow", 250, "🚫", "Impede amigos de localizarem você e te seguirem de chat em chat.", "Avatar e Privacidade", false, [], "Efeito automático de privacidade ao possuir o power.", ""],
  ["noaudies", "Noaudies", 200, "🔇", "Impede que audies enviados toquem automaticamente (clique para ouvir).", "Avatar e Privacidade", false, [], "Efeito automático ao possuir o power.", ""],
  ["away", "Away", 300, "💤", "Mostra um ícone automático de ausente no seu peão quando você está longe do chat.", "Avatar e Privacidade", false, [], "Efeito automático quando você fica ausente.", ""],
  ["show", "Show", 150, "👁️", "Permite que outros usuários vejam sua quantidade de xats e dias.", "Avatar e Privacidade", false, [], "Efeito automático ao possuir o power.", ""],

  // ---- Moderação ----
  ["mod8", "Mod8", 600, "🛡️", "Adiciona 2 horas ao tempo máximo de ban da moderação.", "Moderação", false, [], "Efeito automático para moderadores do grupo.", ""],
  ["tempmod", "Tempmod", 500, "⏱️", "Promove visitantes/membros a moderador por até 24 horas.", "Moderação", false, [], "Use na gestão de membros do grupo para promover temporariamente.", ""],
  ["tempown", "Tempown", 900, "👑", "Promove um usuário a dono por até 24 horas.", "Moderação", false, [], "Use na gestão de membros do grupo para promover temporariamente.", "magic-gold"],
  ["tempmem", "Tempmem", 400, "🎫", "Promove visitantes a membro por até 24 horas.", "Moderação", false, [], "Use na gestão de membros do grupo para promover temporariamente.", ""],
  ["superkick", "Superkick", 600, "🦵", "Permite expulsar cargos menores que você normalmente não poderia expulsar.", "Moderação", false, [], "Efeito automático nas ações de expulsão.", ""],
  ["sinbin", "Sinbin", 550, "🚧", "Remove as habilidades de kick/ban de um moderador por segundos até 24 horas (dono+).", "Moderação", false, [], "Aplique a um moderador na gestão do grupo.", ""],
  ["gag", "Gag", 500, "🤐", "Impede visitantes/membros de falar no chat principal por até 1 hora (moderador+).", "Moderação", true, [], "Aplique a um usuário na gestão do grupo.", ""],
  ["mute", "Mute", 550, "🔇", "Donos+ banem um usuário por até 1 hora sem que ele (ou visitantes) saibam.", "Moderação", false, [], "Aplique a um usuário na gestão do grupo.", ""],
  ["banish", "Banish", 700, "🌫️", "Bane por mais de 1 hora e o usuário não vê as mensagens do chat principal.", "Moderação", false, [], "Aplique ao banir por mais de 1 hora.", ""],
  ["gcontrol", "Gcontrol", 800, "🎛️", "Define o que cada cargo pode fazer: promover, scroller, tempo máximo de ban dos mods, etc.", "Moderação", false, [], "Configure nas opções do grupo; combina com Tickle e Silentm.", ""],
  ["rapid", "Rapid", 450, "🖱️", "Expulsa/bane etc. com um único clique do mouse.", "Moderação", false, [], "Efeito automático nas ações de moderação.", ""],
  ["silentm", "Silentm", 600, "🤫", "Torna um usuário membro sem a mensagem aparecer no chat (donos; ajustável via Gcontrol).", "Moderação", false, [], "Combine com Gcontrol para liberar para outros cargos.", ""],
  ["boot", "Boot", 500, "🥾", "Transfere um usuário para outra sala de chat.", "Moderação", true, [], "Aplique a um usuário escolhendo a sala de destino.", ""],
  ["guestself", "Guestself", 300, "🎭", "Vira visitante em qualquer chat onde você tem cargo, digitando /g.", "Moderação", false, [], "Digite /g no chat para alternar para visitante.", ""],
  ["nopm", "Nopm", 350, "✉️", "Bloqueia mensagens privadas de quem você não adicionou (cargos maiores sempre podem).", "Moderação", false, [], "Efeito automático de privacidade ao possuir o power.", ""],
  ["nopc", "Nopc", 300, "💬", "Impede membros/visitantes não adicionados de iniciar chat privado com você.", "Moderação", false, [], "Efeito automático de privacidade ao possuir o power.", ""],
  ["tickle", "Tickle", 500, "🪶", "Define quem pode banir quem, o scroller, tempo de ban dos mods e mais.", "Moderação", false, [], "Configure nas opções do grupo; par do Gcontrol.", ""],
  ["kickall", "Kickall", 900, "🌪️", "Expulsa todos os visitantes do seu chat de uma vez.", "Moderação", false, [], "Ação única na gestão do grupo.", ""],

  // ---- Grupo ----
  ["gback", "Gback", 500, "🖼️", "Define um fundo de smilie padrão para o seu chat.", "Grupo", false, [], "Atribua o power ao grupo e ative nas configurações do chat.", ""],
  ["gline", "Gline", 450, "😀", "Donos mudam a linha de smilies do chat para um conjunto à escolha.", "Grupo", false, [], "Atribua ao grupo e monte a linha de smilies nas configurações.", ""],
  ["gkaoani", "Gkaoani", 600, "🎈", "Libera 30+ smilies estilo gkaoani para todos no seu grupo.", "Grupo", false, [], "Atribua ao grupo para liberar os smilies a todos.", ""],
  ["gkaliens", "Gkaliens", 700, "👽", "Smilies kaoani de alienígenas para o seu chat.", "Grupo", true, [], "Atribua ao grupo para liberar os smilies a todos.", ""],
  ["gscol", "Gscol", 500, "🎨", "Muda a cor padrão de todos os smilies postados no seu chat.", "Grupo", false, [], "Atribua ao grupo e escolha a cor nas configurações.", ""],
  ["gsound", "Gsound", 550, "🔊", "Muda os sons do seu grupo.", "Grupo", false, [], "Atribua ao grupo e escolha os sons nas configurações.", ""],
  ["banpool", "Banpool", 600, "🟤", "Cria uma sala marrom para usuários banidos (exige Rankpool).", "Grupo", false, ["rankpool"], "Atribua Banpool + Rankpool ao grupo para criar a sala dos banidos.", ""],
  ["rankpool", "Rankpool", 600, "🏊", "Cria uma sala privada para o cargo que você escolher.", "Grupo", false, [], "Atribua ao grupo e escolha o cargo da sala privada.", ""],
  ["announce", "Announce", 450, "📣", "Cria uma mensagem de boas-vindas personalizada para quem entra no chat.", "Grupo", false, [], "Atribua ao grupo e escreva a mensagem nas configurações.", ""],
  ["link", "Link", 400, "🔗", "Cria links personalizados para o seu chat.", "Grupo", false, [], "Atribua ao grupo e crie os links nas configurações.", ""],
  ["bot", "Bot", 800, "🤖", "Permite um bot no seu grupo, com smilies bônus.", "Grupo", false, [], "Atribua ao grupo para liberar o bot.", ""],
  ["supporter", "Supporter", 400, "💖", "Mostre apoio ao seu grupo favorito; os mais apoiados aparecem na página inicial.", "Grupo", false, [], "Atribua ao grupo que você apoia.", ""],
  ["bad", "Bad", 450, "🚫", "Adicione suas próprias palavras proibidas ao filtro do chat, com smilies bônus.", "Grupo", false, [], "Atribua ao grupo e monte a lista nas configurações.", ""],
  ["events", "Events", 500, "📋", "Mostra o registro de ações recentes do chat, como kicks e bans.", "Grupo", false, [], "Atribua ao grupo para ver o registro de eventos.", ""],
  ["lang", "Lang", 700, "🌐", "Cria um idioma personalizado para o chat (250+ itens: cargos, textos de ban/kick...).", "Grupo", false, [], "Atribua ao grupo e personalize os textos nas configurações.", ""],
  ["redirect", "Redirect", 650, "↪️", "Redireciona um chat para outro chat.", "Grupo", false, [], "Atribua ao grupo e defina o destino nas configurações.", ""],

  // ---- Blast ----
  ["blastban", "Blastban", 800, "💥", "Mostra animações quando alguém é banido no chat.", "Blast", true, [], "Power de grupo: atribua 1 = animação 1, 2 = animação 2, 4 = animação 3, 8 = animação 4 (8 libera todas). $blastban=3 escolhe a animação; $blast=off desativa para você.", "magic-crimson"],
  ["blastkick", "Blastkick", 700, "🦶", "Mostra animações quando alguém é expulso do chat.", "Blast", false, [], "Power de grupo: atribua 1/2/4/8 para as animações 1–4; 8 libera todas. $blast=off desativa para você.", ""],
  ["blastde", "Blastde", 700, "⬇️", "Mostra animações quando alguém é rebaixado de cargo no chat.", "Blast", true, [], "Power de grupo: atribua 1/2/4/8 para as animações 1–4; 8 libera todas.", ""],
  ["blastpro", "Blastpro", 700, "⬆️", "Mostra animações quando alguém é promovido de cargo no chat.", "Blast", false, [], "Power de grupo: atribua 1/2/4/8 para as animações 1–4; 8 libera todas.", "magic-gold"],

  // ---- Jogos e game-bans ----
  ["hearts", "Hearts", 600, "♥️", "Jogue o clássico jogo de cartas Copas com até 4 jogadores.", "Jogos", false, [], "Power de grupo: abra o jogo na sala e convide até 4 jogadores.", "magic-crimson"],
  ["darts", "Darts", 550, "🎯", "Jogue dardos sozinho ou contra outros, pontuando no alvo.", "Jogos", false, [], "Power de grupo: abra o jogo na sala.", ""],
  ["switch", "Switch", 550, "🃏", "Seja o mestre do jogo de cartas Switch.", "Jogos", false, [], "Power de grupo: abra o jogo na sala.", ""],
  ["snakerace", "Snakerace", 500, "🐍", "Corrida da cobrinha: coma o número de maçãs primeiro para vencer.", "Jogos", false, [], "Power de grupo: abra o jogo na sala.", "magic-emerald"],
  ["matchrace", "Matchrace", 550, "🏁", "Corrida Matchrace: chegue primeiro à distância definida.", "Jogos", true, [], "Power de grupo: abra o jogo na sala.", ""],
  ["doodlerace", "Doodlerace", 500, "✏️", "Corrida de desenhos: vença criando o melhor doodle.", "Jogos", false, [], "Power de grupo: abra o jogo na sala.", ""],
  ["spacewar", "Spacewar", 600, "🚀", "Atire e destrua os planetas dos outros usuários.", "Jogos", true, [], "Power de grupo: abra o jogo na sala.", ""],
  ["slotban", "Slotban", 500, "🎰", "Ban por caça-níquel: o banido escapa jogando a máquina de slots.", "Jogos", false, [], "Power de grupo: o banido joga para tentar sair do ban.", ""],
  ["snakeban", "Snakeban", 450, "🐍", "Ban da cobrinha: o banido completa o mini-game para ser desbanido.", "Jogos", false, [], "Power de grupo: o banido joga para sair do ban.", ""],
  ["spaceban", "Spaceban", 500, "🛸", "Ban espacial: o banido completa o mini-game espacial para ser desbanido.", "Jogos", true, [], "Power de grupo: o banido joga para sair do ban.", ""],
  ["mazeban", "Mazeban", 450, "🌀", "Ban labirinto: o banido atravessa o labirinto para ser desbanido.", "Jogos", false, [], "Power de grupo: o banido joga para sair do ban.", ""],
  ["codeban", "Codeban", 450, "💻", "Ban de código: o banido completa o mini-game de código para ser desbanido.", "Jogos", false, [], "Power de grupo: o banido joga para sair do ban.", ""],
  ["matchban", "Matchban", 450, "🧩", "Ban de combinar: o banido completa o mini-game de matching para ser desbanido.", "Jogos", true, [], "Power de grupo: o banido joga para sair do ban.", ""],

  // ---- Efeitos FX (inclui os powers da coleção Superfx) ----
  ["magicfx", "Magicfx", 500, "✨", "Adiciona efeitos brilhantes ANIMADOS a qualquer smilie, cintilando no chat, com cores personalizadas.", "Efeitos FX", false, [], "Parte da coleção Superfx. Combine com as cores dos powers Red/Green/Blue/Light.", "magic-neon"],
  ["pulsefx", "Pulsefx", 550, "💓", "Adiciona efeitos brilhantes estilo pulso aos smilies: o fundo pulsa animado no chat.", "Efeitos FX", true, [], "Parte da coleção Superfx.", "magic-crimson"],
  ["spiralfx", "Spiralfx", 500, "🌀", "Adiciona efeitos de espiral aos smilies: a espiral gira animada atrás do rosto no chat.", "Efeitos FX", false, [], "Parte da coleção Superfx.", ""],
  ["vortexfx", "Vortexfx", 550, "🌪️", "Adiciona efeitos de vórtice aos smilies: o vórtice gira animado no chat.", "Efeitos FX", true, [], "Parte da coleção Superfx.", ""],
  ["whirlfx", "Whirlfx", 550, "🍥", "Adiciona efeito de redemoinho aos seus smilies: gira animado no chat.", "Efeitos FX", true, [], "Parte da coleção Superfx.", ""],
  ["clockfx", "Clockfx", 550, "🕐", "Adiciona efeitos giratórios de relógio aos smilies: os ponteiros giram animados no chat.", "Efeitos FX", true, [], "Parte da coleção Superfx.", ""],
  ["glitterfx", "Glitterfx", 500, "🌟", "Adiciona efeitos de glitter aos smilies: o brilho cintila animado no chat.", "Efeitos FX", false, [], "Parte da coleção Superfx.", "magic-gold"],
  ["phasefx", "Phasefx", 550, "🌗", "Adiciona um efeito de fase fantasma aos seus smilies: some e aparece animado no chat.", "Efeitos FX", false, [], "Parte da coleção Superfx.", ""],
  ["bitefx", "Bitefx", 600, "🦷", "Faz um smilie parecer que está sendo comido, balançando animado no chat.", "Efeitos FX", false, [], "Parte da coleção Superfx.", ""],
  ["heartfx", "Heartfx", 500, "💖", "Adiciona efeitos brilhantes de coração aos smilies: o coração pulsa animado no chat.", "Efeitos FX", false, [], "Combine com Heart para fundos de coração.", "magic-crimson"],
  ["nuclear", "Nuclear", 550, "☢️", "Adiciona um efeito nuclear pulsante aos seus smilies no chat.", "Efeitos FX", false, [], "Combine com os modificadores # de cor e forma.", "magic-emerald"],
  ["spin", "Spin", 400, "🔄", "Faz seus smilies girarem 360°, no sentido horário ou anti-horário.", "Efeitos FX", false, [], "Use como camada no chat: (smile#spin) faz o rosto girar sem parar. Combine com Topspin para girar também o fundo.", ""],
  ["topspin", "Topspin", 450, "🌀", "Adiciona giro ao topo e aos fundos dos smilies.", "Efeitos FX", false, ["spin"], "Use com um fundo: (smile#flower#topspin) gira o fundo do smilie. Combine com Spin.", ""],
  ["gamefx", "Gamefx", 500, "🎮", "Efeitos de jogo animados para smilies. Parte da coleção Superfx.", "Efeitos FX", false, [], "Parte da coleção Superfx: peões (hat#h#game21) e (hat#h#game22) com Hat.", ""],
  ["ballfx", "Ballfx", 500, "⚽", "Efeitos de bola animados para smilies: a bola quica no chat. Parte da coleção Superfx.", "Efeitos FX", false, [], "Parte da coleção Superfx: peão (hat#h#ballfx) com Hat.", ""],
  ["gamefx2", "Gamefx2", 550, "🕹️", "Mais efeitos de jogo animados para smilies. Parte da coleção Superfx.", "Efeitos FX", false, [], "Parte da coleção Superfx.", ""],
  ["spacefx", "Spacefx", 550, "🚀", "Efeitos espaciais animados para smilies. Parte da coleção Superfx.", "Efeitos FX", false, [], "Parte da coleção Superfx: peão (hat#h#ufoscan) com Hat.", ""],
  ["firefx", "Firefx", 550, "🔥", "Efeitos de fogo para smilies: a chama tremula animada no chat. Parte da coleção Superfx.", "Efeitos FX", false, [], "Parte da coleção Superfx: peões (hat#h#firefx), (hat#h#fireflame), (hat#h#fireexplode) com Hat.", "magic-crimson"],
  ["illusionfx", "Illusionfx", 550, "🔮", "Efeitos de ilusão para smilies: o efeito some e aparece animado no chat. Parte da coleção Superfx.", "Efeitos FX", false, [], "Parte da coleção Superfx: peões (hat#h#illusion2/3/7/9) com Hat.", ""],
  ["portalfx", "Portalfx", 550, "🌀", "Efeitos de portal para smilies: o portal gira animado no chat. Parte da coleção Superfx.", "Efeitos FX", false, [], "Parte da coleção Superfx: peões (hat#h#portalfx) e (hat#h#portal2) com Hat.", ""],
  ["slimefx", "Slimefx", 500, "🟢", "Efeitos de slime para smilies: o slime quica animado no chat. Parte da coleção Superfx.", "Efeitos FX", false, [], "Parte da coleção Superfx: peões (hat#h#slimefx) e (hat#h#slimedrop) com Hat; troque o h por outro chapéu: (hat#x#slimefx).", "magic-emerald"],
  ["energyfx", "Energyfx", 550, "⚡", "Efeitos de energia para smilies: a energia crepita animada no chat. Parte da coleção Superfx.", "Efeitos FX", false, [], "Parte da coleção Superfx: peões (hat#h#energyfx), (hat#h#energy1/4/6) com Hat.", ""],
  ["lavafx", "Lavafx", 550, "🌋", "Efeitos de lava para smilies: a lava tremula como fogo animado no chat. Parte da coleção Superfx.", "Efeitos FX", false, [], "Parte da coleção Superfx.", "magic-crimson"],
  ["circlefx", "Circlefx", 500, "⭕", "Efeitos de círculo para smilies: o círculo gira animado no chat. Parte da coleção Superfx.", "Efeitos FX", false, [], "Parte da coleção Superfx.", ""],
  ["starfx", "Starfx", 600, "⭐", "Efeitos de estrela para smilies: a estrela cintila animada no chat. Parte da coleção Superfx.", "Efeitos FX", false, [], "Parte da coleção Superfx: peões (hat#h#starfall) e (hat#h#starman) com Hat.", "magic-gold"],

  // ---- Pacotes temáticos de smilies ----
  ["flower", "Flower", 400, "🌸", "Smilies de flores; (flower) também serve de fundo para outros smilies.", "Pacotes Temáticos", false, [], "Use (flower) como fundo: combine com smilies de rosto do pacote.", ""],
  ["zodiac", "Zodiac", 400, "♈", "Smilies dos signos do zodíaco.", "Pacotes Temáticos", false, [], "Use o smilie do seu signo no chat.", ""],
  ["candy", "Candy", 450, "🍬", "Smilies de doces, com dois fundos e duas mãos.", "Pacotes Temáticos", true, [], "Combine os fundos do pacote com outros smilies.", ""],
  ["beach", "Beach", 450, "🏖️", "Smilies divertidos de praia para o verão.", "Pacotes Temáticos", true, [], "Smilies temáticos do pacote.", ""],
  ["music", "Music", 450, "🎵", "Smilies que tocam música pelo aplicativo lateral.", "Pacotes Temáticos", false, [], "Use o app lateral para montar smilies musicais.", ""],
  ["animal", "Animal", 400, "🐾", "Smilies de animais (power de grupo).", "Pacotes Temáticos", false, [], "Atribua ao grupo para liberar a todos.", ""],
  ["hero", "Hero", 500, "🦸", "Smilies de super-herói: seja o próximo herói!", "Pacotes Temáticos", true, [], "Smilies temáticos do pacote.", ""],
  ["fantasy", "Fantasy", 450, "🐉", "Smilies do mundo da fantasia.", "Pacotes Temáticos", false, [], "Smilies temáticos do pacote.", ""],
  ["love", "Love", 450, "❤️", "Smilies de amor e flix (fundos animados) para grupos.", "Pacotes Temáticos", false, [], "Atribua ao grupo para liberar os flix de amor.", "magic-crimson"],
  ["fairy", "Fairy", 500, "🧚", "Flix de fadas (fundos animados) e smilies.", "Pacotes Temáticos", true, [], "Atribua ao grupo para liberar os flix.", ""],
  ["feast", "Feast", 500, "🍔", "25+ smilies de comida e até 4 flix.", "Pacotes Temáticos", true, [], "Atribua ao grupo para liberar os flix.", ""],
  ["adventure", "Adventure", 450, "🗺️", "Smilies temáticos de aventura.", "Pacotes Temáticos", true, [], "Smilies temáticos do pacote.", ""],
  ["winter", "Winter", 450, "❄️", "Flix de inverno (fundo animado) para o chat, com smilies bônus.", "Pacotes Temáticos", false, [], "Atribua ao grupo para liberar o flix.", ""],
  ["horror", "Horror", 500, "👻", "Flix de terror (fundos animados) e smilies bônus de horror.", "Pacotes Temáticos", true, [], "Atribua ao grupo para liberar os flix.", ""],
  ["christmas", "Christmas", 500, "🎄", "26 smilies e efeitos de Natal.", "Pacotes Temáticos", true, [], "Smilies temáticos do pacote.", "magic-emerald"],
  ["halloween", "Halloween", 450, "🎃", "Smilies de Halloween.", "Pacotes Temáticos", true, [], "Smilies temáticos do pacote.", ""],
  ["valentine", "Valentine", 400, "💘", "Smilies de Dia dos Namorados: coração, cupido, anel, rosa...", "Pacotes Temáticos", false, [], "Smilies temáticos do pacote.", "magic-crimson"],
  ["anime", "Anime", 450, "🎌", "Smilies de anime, tops, cabelos e acessórios. Parte da coleção Superanime.", "Pacotes Temáticos", false, [], "Parte da coleção Superanime: peões (hat#h#anime) e (hat#h#anime2) com Hat.", ""],

  // ---- Powers da coleção Superanime ----
  ["manga", "Manga", 450, "📚", "Smilies e peões de mangá. Parte da coleção Superanime.", "Coleção Superanime", false, [], "Parte da Superanime: peão (hat#h#manga) com Hat.", ""],
  ["ani1", "Ani1", 450, "🎎", "Peões de anime clássicos. Parte da coleção Superanime.", "Coleção Superanime", false, [], "Parte da Superanime: peões (hat#h#ani1g) e (hat#h#ani1o) com Hat.", ""],
  ["cutie", "Cutie", 400, "🌸", "Smilies fofos de anime. Parte da coleção Superanime.", "Coleção Superanime", false, [], "Parte da Superanime: peão (hat#h#cutie) com Hat.", ""],
  ["coolz", "Coolz", 400, "😎", "Smilies descolados de anime. Parte da coleção Superanime.", "Coleção Superanime", false, [], "Parte da Superanime: peões (hat#h#coolz) e (hat#h#coolz2) com Hat.", ""],
  ["blueoni", "Blueoni", 450, "👹", "Peões de oni azul. Parte da coleção Superanime.", "Coleção Superanime", false, [], "Parte da Superanime: peões (hat#h#boni1) e (hat#h#boni2) com Hat.", ""],
  ["animegirl", "Animegirl", 450, "👧", "Peões de garota anime. Parte da coleção Superanime.", "Coleção Superanime", false, [], "Parte da Superanime: peões (hat#h#anigirl1) e (hat#h#anigirl2) com Hat.", ""],
  ["aprincess", "Aprincess", 500, "👸", "Peões de princesa anime. Parte da coleção Superanime.", "Coleção Superanime", false, [], "Parte da Superanime.", "magic-gold"],
  ["battle", "Battle", 500, "⚔️", "Peões de batalha anime. Parte da coleção Superanime.", "Coleção Superanime", false, [], "Parte da Superanime: peões (hat#h#battle1) e (hat#h#battle2) com Hat.", ""],
];

export const POWERS_CATALOG: PowerDef[] = RAW.map(([id, name, price, icon, desc, category, limited, requires, combo, previewClass]) => ({
  id,
  name,
  price,
  icon,
  desc,
  category,
  limited,
  requires,
  combo,
  previewClass: previewClass ?? "",
}));

// Powers that are part of the xat catalogue (everything except the original
// FinFo magics) — used for the AllPowers / EveryPower set progress.
export const XAT_POWER_IDS: string[] = POWERS_CATALOG.filter((p) => p.category !== "Magias FinFo").map((p) => p.id);
export const ALLPOWERS_IDS: string[] = POWERS_CATALOG.filter((p) => p.category !== "Magias FinFo" && !p.limited).map((p) => p.id);

export type CollectionDef = {
  id: string;
  name: string;
  icon: string;
  desc: string;
  requiredIds: string[];
  examples: string[];
};

export const COLLECTIONS: CollectionDef[] = [
  {
    id: "superfx",
    name: "Superfx",
    icon: "🌀",
    desc: "Coleção de peões FX antigos. Coleções não são powers: não dá para comprar nem trocar a coleção — você monta tendo pelo menos 1 de cada power exigido. Desative com /-superfx e reative com /+superfx no chat.",
    requiredIds: ["magicfx", "pulsefx", "spiralfx", "vortexfx", "whirlfx", "clockfx", "glitterfx", "phasefx", "bitefx", "gamefx", "ballfx", "gamefx2", "spacefx", "firefx", "illusionfx", "portalfx", "slimefx", "energyfx", "lavafx", "circlefx"],
    examples: ["(hat#h#slimefx)", "(hat#h#sparklefx)", "(hat#h#firefx)", "(hat#h#magicfx)", "(hat#x#slimefx)", "(hat#Erh#sparklefx)"],
  },
  {
    id: "superanime",
    name: "Superanime",
    icon: "🎌",
    desc: "Coleção de peões de anime antigos, com os smilies (superanime) e (sanime1–4). Monte tendo 1 de cada power exigido; desative com /-superanime e reative com /+superanime.",
    requiredIds: ["anime", "manga", "ani1", "cutie", "coolz", "blueoni", "animegirl", "aprincess", "battle"],
    examples: ["(hat#h#anime)", "(hat#h#manga)", "(hat#h#cutie)", "(hat#h#battle1)", "(superanime)", "(sanime1)"],
  },
  {
    id: "allpowers",
    name: "AllPowers",
    icon: "🚀",
    desc: "Conjunto com 1 de cada power padrão (sem os limitados): libera o smilie AllPowers, o chapéu Ovo Dourado (hat#e) e os efeitos #allpowers nos smilies — (smile#allpowers) põe um foguete, e (d#allpowers#w1) troca o foguete por um anel.",
    requiredIds: ALLPOWERS_IDS,
    examples: ["(hat#e)", "(smile#allpowers)", "(d#allpowers#w1)", "(blueman#allpowers#w1)"],
  },
  {
    id: "everypower",
    name: "EveryPower",
    icon: "💚",
    desc: "Conjunto com 1 de CADA power lançado, incluindo os limitados: libera o peão Esmeralda EveryPower em 7 cores e posição mais alta na lista de visitantes. Códigos: (hat#Ehh) verde, (hat#Ekh) rosa, (hat#Ebh) azul, (hat#Eph) roxo, (hat#Egh) dourado, (hat#Erh) rubi, (hat#Evh) céu — troque o h por um chapéu: (hat#Ekr). Desative com /-everypower.",
    requiredIds: XAT_POWER_IDS,
    examples: ["(hat#Ehh)", "(hat#Ekr)", "(hat#Erh)", "(hat#Epa)", "(hat#Erh#sparklefx)"],
  },
];

export const POWER_SOURCES = [
  { label: "Wiki oficial do xat — lista de Powers", url: "https://wiki.xat.com/powers" },
  { label: "Wiki oficial do xat — Hat", url: "https://wiki.xat.com/hat" },
  { label: "Wiki oficial do xat — Nameglow", url: "https://wiki.xat.com/nameglow" },
  { label: "Wiki oficial do xat — Namecolor", url: "https://wiki.xat.com/namecolor" },
  { label: "Wiki oficial do xat — Namegrad", url: "https://wiki.xat.com/namegrad" },
  { label: "Wiki oficial do xat — Blastban", url: "https://wiki.xat.com/blastban" },
  { label: "Wiki oficial do xat — Superfx", url: "https://wiki.xat.com/superfx" },
  { label: "Wiki oficial do xat — AllPowers", url: "https://wiki.xat.com/allpowers" },
  { label: "Wiki oficial do xat — EveryPower", url: "https://wiki.xat.com/everypower" },
  { label: "Espelho rxat da wiki — lista de Powers (IDs 0–235)", url: "https://util.rxat.ro/powers?p=14" },
  { label: "Espelho rxat da wiki — Namewave (onda o1/o2/o3, ângulo ±45°)", url: "https://util.rxat.ro/Namewave" },
  { label: "Espelho rxat da wiki — Ruby/Jewel", url: "https://util.rxat.ro/ruby" },
  { label: "Wiki nxat — Nameflag (variáveis e exemplos)", url: "https://wiki.nx4t.in/index.php?title=Nameflag" },
  { label: "Statusfx — 13 efeitos, 4 unidades, velocidade 1–6", url: "https://util.nxat.eu/statusfx" },
  { label: "xatools — Namecolor (glow#GLOW#TEXTO)", url: "https://xatools.net/en/namecolor/" },
  { label: "xatools — Jewel/Ruby (efeitos e limite do verde)", url: "https://xatools.net/en/jewel-ruby/" },
  { label: "Guia oficial de testes — camadas bkg/hands/behind", url: "https://test.xat.chat/smiley-testing-guide-beginners/" },
];
