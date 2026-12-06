# FinFo standalone — notas de build

Isto NÃO é o espaço Hatch ao vivo (`~/workspace/ts-spaces/tracfe/`). É a
exportação standalone do FinFo para hospedagem própria (RTCloud) e app
de desktop (Tauri). É um projeto Bun comum:

- `bun install` — instala as dependências
- `bun run build` — compila o cliente React para `client/dist/`
- `bun start` — sobe o servidor em `server/src/server.ts`
  (aplica as migrações Drizzle em `drizzle/` e serve o cliente)
- `bun run typecheck` — typecheck do servidor e do cliente

Não edite o espaço ao vivo a partir daqui: as mudanças no FinFo
continuam sendo feitas no espaço Hatch e depois portadas para cá com
o script de transformação (ver README.md, seção "Como esta pasta foi
gerada").

Banco: `DB_PATH` (padrão `./data/finfo.db`). Nunca commite arquivos
`.db` nem `.env` — a produção começa com banco limpo.
