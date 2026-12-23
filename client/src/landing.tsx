// Página pública do FinFo (ideia da home do Discord): apresenta o sistema
// para quem ainda não conhece, com CTA para abrir no navegador e baixar
// o app de Windows. Aparece na raiz para quem não está logado (navegador)
// e em /download e /conhecer para qualquer visitante. Quem já está logado
// ou usa o app de desktop nunca é desviado para cá sem pedir.
import canalImg from "./landing/canal.png";
import dmImg from "./landing/dm.png";

// Instalador de Windows da release atual. O app de desktop carrega o site
// remoto, então ele sempre abre a versão mais nova do FinFo mesmo sendo
// uma release anterior à do site.
export const FINFO_WINDOWS_DOWNLOAD_URL =
  "https://github.com/AllefOliveiraLuby/finfo/releases/download/v1.0.23/FinFo_1.0.23_x64-setup.exe";
export const FINFO_RELEASES_URL = "https://github.com/AllefOliveiraLuby/finfo/releases";

const FEATURES: { icon: string; title: string; text: string }[] = [
  {
    icon: "🎙️",
    title: "Voz que entra num clique",
    text: "Clique no canal de voz e já está dentro: microfone com redução de ruído RNNoise, volume por pessoa e medidor de ping para saber se a conexão está boa.",
  },
  {
    icon: "📺",
    title: "Transmita sua tela ao vivo",
    text: "Compartilhe a janela do jogo ou a tela inteira com câmera junto, grade de participantes e até 50 espectadores por transmissão — sem capturar a voz de quem assiste.",
  },
  {
    icon: "#️⃣",
    title: "Canais de texto e voz",
    text: "Servidores com categorias, canais privados com cadeado, tópicos, mensagens fixadas, busca, reações e respostas — a conversa organizada do seu jeito.",
  },
  {
    icon: "👑",
    title: "Cargos e permissões de verdade",
    text: "Crie cargos com cor e hierarquia, defina quem pode ver, falar e gerenciar cada canal e veja tudo aplicar em tempo real para todo mundo.",
  },
  {
    icon: "💬",
    title: "Conversa privada de verdade",
    text: "Amigos, mensagens diretas em tela própria e presença completa (online, ausente, não perturbe, invisível). Sua DM é só sua e da outra pessoa.",
  },
  {
    icon: "🖼️",
    title: "Seu perfil, sua cara",
    text: "Avatar e banner com foto ou GIF de até 10 MB, status personalizado e cor do nome pelo cargo mais alto — grátis, sem loja no caminho.",
  },
];

function MockStream() {
  return (
    <div className="rounded-2xl bg-[#1e1f22] p-3 shadow-2xl border border-white/10" aria-hidden="true">
      <div className="flex items-center gap-2 px-1 pb-3 text-sm text-zinc-300">
        <span>🔊</span>
        <strong className="text-white">Sala Principal</strong>
        <span className="text-zinc-500">|</span>
        <span className="inline-flex items-center gap-1.5 text-rose-300">
          <span className="w-2 h-2 rounded-full bg-[#f23f43]" /> ao vivo
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="relative aspect-video rounded-xl bg-gradient-to-br from-[#5865f2] to-[#8b5cf6] flex items-center justify-center">
          <span className="text-5xl">🎮</span>
          <span className="absolute left-2 bottom-2 text-xs bg-black/70 text-white rounded px-2 py-1">
            Você <span className="bg-[#f23f43] rounded px-1 font-bold">AO VIVO</span>
          </span>
        </div>
        <div className="relative aspect-video rounded-xl bg-[#111214] flex items-center justify-center">
          <span className="text-5xl">🐱</span>
          <span className="absolute left-2 bottom-2 text-xs bg-black/70 text-white rounded px-2 py-1">Amigo na câmera</span>
        </div>
        <div className="relative aspect-video rounded-xl bg-[#111214] flex items-center justify-center">
          <span className="text-5xl">🎧</span>
          <span className="absolute left-2 bottom-2 text-xs bg-black/70 text-white rounded px-2 py-1">Na voz</span>
        </div>
        <div className="aspect-video rounded-xl bg-[#111214] flex flex-col items-center justify-center text-zinc-400">
          <span className="text-3xl">＋</span>
          <span className="text-sm mt-1">Convidar</span>
        </div>
      </div>
      <div className="flex justify-center gap-3 pt-4 pb-1">
        <span className="w-11 h-11 rounded-full bg-[#2b2d31] flex items-center justify-center">🎙️</span>
        <span className="w-11 h-11 rounded-full bg-[#2b2d31] flex items-center justify-center">🎧</span>
        <span className="w-11 h-11 rounded-full bg-[#f23f43] flex items-center justify-center">📺</span>
        <span className="w-11 h-11 rounded-full bg-[#f23f43] flex items-center justify-center">📞</span>
      </div>
    </div>
  );
}

export function LandingPage({ onEnter, loggedIn }: { onEnter: () => void; loggedIn?: boolean }) {
  return (
    <div data-tema="escuro" className="min-h-screen bg-[#313338] text-zinc-100 overflow-y-auto" style={{ fontFamily: "'gg sans','Segoe UI',system-ui,sans-serif" }}>
      {/* Barra superior */}
      <header className="max-w-7xl mx-auto flex items-center justify-between px-6 py-5">
        <div className="flex items-center gap-3">
          <span className="w-11 h-11 rounded-2xl bg-[#5865f2] flex items-center justify-center text-2xl font-black text-white shadow-lg">F</span>
          <span className="text-2xl font-black tracking-tight">FinFo</span>
        </div>
        <nav className="hidden md:flex items-center gap-8 text-sm font-semibold text-zinc-300">
          <a className="hover:text-white" href="#recursos">Recursos</a>
          <a className="hover:text-white" href="#como-funciona">Como funciona</a>
          <a className="hover:text-white" href="#baixar">Baixar</a>
        </nav>
        <button type="button" onClick={onEnter} className="bg-white text-[#313338] font-bold rounded-full px-5 py-2.5 hover:shadow-xl transition">
          {loggedIn ? "Abrir o FinFo" : "Entrar"}
        </button>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-[#5865f2] via-[#4752c4] to-[#313338]" aria-hidden="true" />
        <div className="relative max-w-7xl mx-auto px-6 pt-14 pb-10 text-center">
          <h1 className="text-5xl md:text-7xl font-black leading-[1.05] max-w-4xl mx-auto">
            Sua comunidade,<br />do seu jeito.
          </h1>
          <p className="mt-6 text-lg md:text-xl text-indigo-100 max-w-2xl mx-auto">
            O FinFo é o lugar para reunir sua galera: servidores privados com canais de texto e voz,
            transmissão de tela ao vivo, cargos e conversa privada — direto no navegador ou no app de Windows.
          </p>
          <div className="mt-9 flex flex-wrap justify-center gap-4">
            <a
              href={FINFO_WINDOWS_DOWNLOAD_URL}
              className="inline-flex items-center gap-2 bg-white text-[#313338] text-lg font-bold rounded-full px-8 py-4 shadow-xl hover:-translate-y-0.5 transition"
            >
              ⬇️ Baixar para Windows
            </a>
            <button
              type="button"
              onClick={onEnter}
              className="inline-flex items-center gap-2 bg-[#232428] text-white text-lg font-bold rounded-full px-8 py-4 shadow-xl hover:-translate-y-0.5 transition"
            >
              Abrir o FinFo no navegador
            </button>
          </div>
          <p className="mt-4 text-sm text-indigo-200">Grátis · Windows 10/11 64 bits · ou use no navegador, sem instalar nada</p>
          <div className="mt-12 rounded-2xl overflow-hidden shadow-2xl border border-black/40 text-left">
            <img src={canalImg} alt="Tela do FinFo: servidor com canais de texto e voz, conversa e lista de membros" className="w-full block" />
          </div>
        </div>
      </section>

      {/* Recursos */}
      <section id="recursos" className="max-w-7xl mx-auto px-6 py-20">
        <h2 className="text-4xl md:text-5xl font-black text-center">Tudo que sua galera precisa</h2>
        <p className="text-center text-zinc-400 mt-4 text-lg">Sem complicação: crie o servidor, mande o convite e comece a conversar.</p>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5 mt-12">
          {FEATURES.map((f) => (
            <article key={f.title} className="bg-[#2b2d31] rounded-2xl p-7 border border-white/5 hover:border-[#5865f2]/60 transition">
              <div className="text-4xl" aria-hidden="true">{f.icon}</div>
              <h3 className="text-xl font-bold mt-4">{f.title}</h3>
              <p className="text-zinc-400 mt-2 leading-relaxed">{f.text}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Stream */}
      <section className="bg-[#2b2d31]">
        <div className="max-w-7xl mx-auto px-6 py-20 grid lg:grid-cols-2 gap-12 items-center">
          <div>
            <h2 className="text-4xl md:text-5xl font-black leading-tight">Entre na voz.<br />Transmita ao vivo.</h2>
            <p className="text-zinc-400 text-lg mt-5 leading-relaxed">
              Clicou no canal de voz, entrou. Ligue a câmera, compartilhe a janela do jogo e assista
              à tela dos amigos na mesma grade — com selo AO VIVO, contagem de espectadores e barra de
              controles igual à que você já conhece.
            </p>
            <ul className="mt-6 space-y-3 text-zinc-300">
              <li>✅ Redução de ruído do microfone (RNNoise)</li>
              <li>✅ Qualidade e FPS da transmissão ajustáveis</li>
              <li>✅ A voz de quem assiste não vaza para a transmissão</li>
            </ul>
          </div>
          <MockStream />
        </div>
      </section>

      {/* DM */}
      <section className="max-w-7xl mx-auto px-6 py-20 grid lg:grid-cols-2 gap-12 items-center">
        <div className="rounded-2xl overflow-hidden shadow-2xl border border-black/40 order-2 lg:order-1">
          <img src={dmImg} alt="Conversa privada no FinFo, com lista de amigos e perfil ao lado" className="w-full block" />
        </div>
        <div className="order-1 lg:order-2">
          <h2 className="text-4xl md:text-5xl font-black leading-tight">Privado é privado.</h2>
          <p className="text-zinc-400 text-lg mt-5 leading-relaxed">
            Servidores só por convite, canais privados só para quem tem o cargo certo e mensagens
            diretas que só você e a outra pessoa veem. Presença completa para saber quem está por aí —
            ou fique invisível quando quiser sossego.
          </p>
          <ul className="mt-6 space-y-3 text-zinc-300">
            <li>✅ Convite por link, com validade e limite de usos</li>
            <li>✅ Cargos com permissões por canal</li>
            <li>✅ Amigos, DMs e status personalizado</li>
          </ul>
        </div>
      </section>

      {/* Como funciona */}
      <section id="como-funciona" className="bg-[#2b2d31]">
        <div className="max-w-7xl mx-auto px-6 py-20">
          <h2 className="text-4xl md:text-5xl font-black text-center">Comece em menos de um minuto</h2>
          <div className="grid md:grid-cols-3 gap-5 mt-12 text-center">
            {[
              ["1", "Crie sua conta", "Usuário e senha ou login com Google. Sem cartão, sem pegadinha."],
              ["2", "Crie ou entre num servidor", "Monte o seu espaço ou aceite o convite de um amigo pelo link."],
              ["3", "Converse, fale, transmita", "Texto, voz, câmera e tela ao vivo — no navegador ou no app."],
            ].map(([n, title, text]) => (
              <div key={n} className="bg-[#313338] rounded-2xl p-8 border border-white/5">
                <div className="w-12 h-12 mx-auto rounded-full bg-[#5865f2] text-white text-xl font-black flex items-center justify-center">{n}</div>
                <h3 className="text-xl font-bold mt-5">{title}</h3>
                <p className="text-zinc-400 mt-2">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Baixar */}
      <section id="baixar" className="max-w-7xl mx-auto px-6 py-20 text-center">
        <h2 className="text-4xl md:text-5xl font-black">Pronto para começar?</h2>
        <p className="text-zinc-400 text-lg mt-4 max-w-2xl mx-auto">
          Baixe o app para Windows e tenha o FinFo sempre à mão — ele abre direto na sua conta e
          se mantém atualizado sozinho. Prefere não instalar? Abra no navegador.
        </p>
        <div className="mt-9 flex flex-wrap justify-center gap-4">
          <a href={FINFO_WINDOWS_DOWNLOAD_URL} className="inline-flex items-center gap-2 bg-[#5865f2] hover:bg-[#4752c4] text-white text-lg font-bold rounded-full px-8 py-4 shadow-xl transition">
            ⬇️ Baixar para Windows
          </a>
          <button type="button" onClick={onEnter} className="inline-flex items-center gap-2 bg-white text-[#313338] text-lg font-bold rounded-full px-8 py-4 shadow-xl transition">
            Abrir no navegador
          </button>
        </div>
        <p className="mt-5 text-sm text-zinc-500">
          Instalador oficial (versão 1.0.23) · <a className="underline hover:text-zinc-300" href={FINFO_RELEASES_URL}>todas as versões</a>
        </p>
      </section>

      <footer className="bg-[#1e1f22]">
        <div className="max-w-7xl mx-auto px-6 py-10 flex flex-wrap items-center justify-between gap-4 text-sm text-zinc-400">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-[#5865f2] flex items-center justify-center font-black text-white">F</span>
            <strong className="text-white">FinFo</strong>
            <span>— comunidades privadas</span>
          </div>
          <nav className="flex gap-6">
            <a className="hover:text-white" href="/privacidade">Privacidade</a>
            <a className="hover:text-white" href="/termos">Termos</a>
            <a className="hover:text-white" href={FINFO_RELEASES_URL}>Versões</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
