import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";
import { installTheme } from "./theme";
import { installZoom } from "./zoom";

// Zoom da interface (Ctrl +/−/0, persistido) — antes do render para
// aplicar o nível salvo sem piscar. Vale no site e no app de desktop
// (que carrega este mesmo cliente). Ver zoom.ts.
installZoom();
installTheme();

// Convite por LINK: o código pode vir no caminho (/invite/FNF-...) ou
// na query (?invite=FNF-...). Guarda antes de qualquer limpeza da URL —
// o redirect do Google volta para /?token=... sem o código, então o
// convite pendente sobrevive em localStorage até ser aceito ou descartado.
try {
  const params = new URLSearchParams(window.location.search);
  const fromPath = /^\/invite\/([A-Za-z0-9-]+)\/?$/.exec(window.location.pathname)?.[1] ?? "";
  const invite = (params.get("invite") ?? fromPath ?? "").trim().toUpperCase();
  if (invite) localStorage.setItem("finfo_pending_invite", invite);
} catch {
  /* armazenamento indisponível: o convite por código digitado continua funcionando */
}

// OAuth Google: o servidor redireciona para /?token=<sessão> depois do
// login no Google. Guarda o token na mesma chave de antes e limpa a URL.
try {
  const params = new URLSearchParams(window.location.search);
  const token = params.get("token");
  if (token) {
    localStorage.setItem("tracfe_session_token", token);
    window.history.replaceState({}, "", window.location.pathname + window.location.hash);
  }
} catch {
  /* armazenamento indisponível: o login por senha continua funcionando */
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
  },
});

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <div className="hatch-space-root" data-hatch-space-root>
        <App />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
