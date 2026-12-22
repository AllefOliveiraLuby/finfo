// Banco standalone do FinFo: SQLite local + Drizzle.
//
// - O arquivo fica em DB_PATH (padrão ./data/finfo.db). Na Railway, monte
//   o volume persistente em /data e defina DB_PATH=/data/finfo.db — sem
//   volume, o banco some a cada deploy/reinício.
// - As migrações em ./drizzle (0001–0006) são aplicadas na abertura.
//   O banco de produção começa VAZIO: nenhum dado de demonstração e
//   nenhuma conta de teste são copiados (ver actions.ts / seedIfEmpty).
// - WAL ligado para o servidor aguentar leituras concorrentes do chat/voz.
import { Database } from "bun:sqlite";
import { drizzle, type BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import * as schema from "./schema";

const dbPath = process.env.DB_PATH ?? "./data/finfo.db";
mkdirSync(dirname(dbPath), { recursive: true });

const sqlite = new Database(dbPath);
sqlite.exec("PRAGMA journal_mode = WAL;");
sqlite.exec("PRAGMA foreign_keys = ON;");
// Com WAL, NORMAL não corrompe o banco e evita um fsync por gravação (cada
// sinal da voz é uma). Numa queda de energia podem se perder as últimas
// gravações, nunca a consistência.
sqlite.exec("PRAGMA synchronous = NORMAL;");

// Fase 0 (backup + observabilidade): o caminho resolvido e o handle cru
// do bun:sqlite. O handle cru existe para o snapshot consistente via
// serialize() (ver server/src/backup.ts) — o Drizzle não expõe backup.
// Nada aqui muda o comportamento do banco.
export const DB_PATH = dbPath;
export const sqliteDb = sqlite;

export const db: BunSQLiteDatabase<typeof schema> = drizzle(sqlite, {
  schema,
});

migrate(db, { migrationsFolder: join(import.meta.dir, "../../drizzle") });
console.log(`[finfo] SQLite pronto: ${dbPath}`);
