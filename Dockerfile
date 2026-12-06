# FinFo standalone — imagem Bun (o servidor roda em Bun).
#
# NÃO é usada pela RTCloud: lá o deploy é pelo painel (GitHub/ZIP), que
# detecta o Node.js pelo package.json, instala com npm e roda
# `npm run build` + `npm run start`. Este Dockerfile fica guardado para
# o caso de o FinFo mudar para um host Docker (VPS etc.).
FROM oven/bun:1.3 AS build
WORKDIR /app
COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1.3-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json bun.lock* ./
RUN bun install --production --frozen-lockfile
COPY --from=build /app/client/dist ./client/dist
COPY --from=build /app/server ./server
COPY --from=build /app/drizzle ./drizzle
# O banco vive no volume persistente (/data na Railway). Sem volume, o
# SQLite some a cada deploy — ver README (DB_PATH). Na RTCloud não há
# volume separado: o banco fica em ./data/finfo.db, dentro dos arquivos
# da aplicação (10 GB por aplicação) — faça snapshot/backup no painel
# antes de cada redeploy, ver README.
RUN mkdir -p /data
EXPOSE 3000
CMD ["bun", "./server/src/server.ts"]
