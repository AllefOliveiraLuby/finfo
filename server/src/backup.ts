// Backup automático do SQLite — Fase 0, item 1 do plano de migração
// (docs/arquitetura-discord-vs-finfo.md §4).
//
// O banco de produção vive dentro dos arquivos da app na RTCloud, sem
// volume separado. Este módulo expõe o snapshot via GET /admin/backup
// (ver server.ts); o fetch para fora da RTCloud + rotação é feito pelo
// script externo scripts/backup-fetch.sh, que roda por cron na VPS.
//
// Consistência (WAL ligado): NUNCA se copia o arquivo quente. O snapshot
// usa `Database.serialize()` do bun:sqlite, que devolve uma imagem
// transacionalmente consistente do banco (inclui o que ainda está no
// WAL). Antes de servir, a cópia é verificada com PRAGMA integrity_check
// num arquivo temporário — snapshot corrompido nunca sai do servidor.
//
// Autenticação (duas vias, qualquer uma basta):
//   1. Token dedicado: Authorization: Bearer <FINFO_ADMIN_BACKUP_TOKEN>
//      (variável de ambiente, documentada em .env.example, nunca em
//      código). É a via do cron: não expira, não depende de sessão.
//   2. Sessão de admin: o mesmo token de sessão do app (Bearer ou
//      ?token=) de uma conta reconhecida por appAdminUserId()
//      (FINFO_ADMIN_USER_ID). Sem FINFO_ADMIN_BACKUP_TOKEN configurado,
//      só esta via funciona.
// Respostas de erro não distinguem "token errado" de "não-admin" além do
// status (401 sem credencial válida, 403 sessão válida mas não-admin).
// Nenhum token, senha ou segredo é registrado em log.
import { Database } from "bun:sqlite";
import { createHash, timingSafeEqual } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { and, eq, gt } from "drizzle-orm";
import { DB_PATH, db, sqliteDb } from "./db";
import { isAppAdmin } from "./dev-platform";
import { recordBackup } from "./observability";
import * as schema from "./schema";

export interface BackupSnapshot {
  bytes: Uint8Array;
  sha256: string;
  sizeBytes: number;
  createdAt: string;
  dbFile: string;
}

/**
 * Gera um snapshot consistente do SQLite e verifica a integridade da
 * cópia antes de devolver. Lança erro se a verificação falhar.
 */
export function createBackupSnapshot(): BackupSnapshot {
  const bytes = sqliteDb.serialize();
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  // Verificação: grava a cópia num arquivo temporário e roda o
  // integrity_check do SQLite nela. Se falhar, nada é servido.
  const dir = mkdtempSync(join(tmpdir(), "finfo-backup-"));
  try {
    const tmpFile = join(dir, "finfo.db");
    writeFileSync(tmpFile, bytes);
    const check = new Database(tmpFile, { readonly: true });
    try {
      const row = check.query("PRAGMA integrity_check").get() as { integrity_check?: string } | null;
      if (row?.integrity_check !== "ok") {
        throw new Error(`integrity_check falhou: ${row?.integrity_check ?? "sem resultado"}`);
      }
    } finally {
      check.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return {
    bytes,
    sha256,
    sizeBytes: bytes.length,
    createdAt: new Date().toISOString(),
    dbFile: basename(DB_PATH),
  };
}

function timingSafeEq(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf-8");
  const bb = Buffer.from(b, "utf-8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function bearerOrQueryToken(req: Request): string | null {
  const auth = req.headers.get("authorization") ?? "";
  if (auth.startsWith("Bearer ")) {
    const t = auth.slice("Bearer ".length).trim();
    if (t) return t;
  }
  const q = new URL(req.url).searchParams.get("token");
  return q && q.trim() ? q.trim() : null;
}

type BackupAuth =
  | { ok: true; via: "backup-token" | "admin-session" }
  | { ok: false; status: 401 | 403; error: string };

/** Valida a credencial do pedido de backup (token dedicado ou sessão admin). */
export async function authorizeBackup(req: Request): Promise<BackupAuth> {
  const credential = bearerOrQueryToken(req);
  if (!credential) {
    return { ok: false, status: 401, error: "Backup exige autenticação (Bearer FINFO_ADMIN_BACKUP_TOKEN ou sessão de admin)." };
  }
  const backupToken = (process.env.FINFO_ADMIN_BACKUP_TOKEN ?? "").trim();
  if (backupToken && timingSafeEq(credential, backupToken)) {
    return { ok: true, via: "backup-token" };
  }
  // Via sessão do app: token opaco na tabela sessions, não expirado,
  // pertencente ao admin do app. Sem renovação deslizante aqui — o
  // backup não deve estender sessão de ninguém.
  const rows = await db
    .select()
    .from(schema.sessions)
    .where(and(eq(schema.sessions.token, credential), gt(schema.sessions.expiresAt, Date.now())));
  const session = rows[0];
  if (!session) {
    return { ok: false, status: 401, error: "Credencial de backup inválida ou sessão expirada." };
  }
  if (!(await isAppAdmin(session.userId))) {
    return { ok: false, status: 403, error: "Backup restrito ao administrador do app." };
  }
  return { ok: true, via: "admin-session" };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

/**
 * GET /admin/backup — devolve o snapshot do SQLite como download binário
 * (application/octet-stream), com o SHA-256 no header
 * X-Finfo-Backup-Sha256 para o script de fetch verificar. Nunca registra
 * a credencial em log.
 */
export async function handleBackupRequest(req: Request): Promise<Response> {
  const auth = await authorizeBackup(req);
  if (!auth.ok) return json({ error: auth.error }, auth.status);
  let snapshot: BackupSnapshot;
  try {
    snapshot = createBackupSnapshot();
  } catch (err) {
    console.error("[finfo] Falha ao gerar snapshot de backup:", err instanceof Error ? err.message : "erro desconhecido");
    return json({ error: "Falha ao gerar o snapshot do banco." }, 500);
  }
  recordBackup(snapshot.sizeBytes);
  const stamp = snapshot.createdAt.replace(/[-:T]/g, "").slice(0, 14); // YYYYMMDDHHMMSS
  const filename = `finfo-${stamp}.db`;
  return new Response(snapshot.bytes, {
    status: 200,
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="${filename}"`,
      "x-finfo-backup-sha256": snapshot.sha256,
      "x-finfo-backup-bytes": String(snapshot.sizeBytes),
      "x-finfo-backup-created-at": snapshot.createdAt,
      "cache-control": "no-store",
    },
  });
}
