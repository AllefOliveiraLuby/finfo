// Observabilidade mínima — Fase 0, item 5 do plano de migração
// (docs/arquitetura-discord-vs-finfo.md §4).
//
// Um único módulo: log estruturado em JSON por request do /actions
// (action, duração em ms, ok/erro — NUNCA token, senha, segredo ou
// argumentos no log), contadores em memória e tamanho do banco.
// Nada aqui muda o comportamento do app: só observa.
//
// GET /metrics expõe o snapshot (ver server.ts). É público de propósito:
// só há contadores, latências e tamanho do banco — nenhum dado de
// usuário, nenhuma credencial, nenhum conteúdo de mensagem.
import { statSync } from "node:fs";
import { basename } from "node:path";
import { DB_PATH } from "./db";
import { gatewayConnectionCount } from "./dev-gateway";

const startedAt = Date.now();

interface ActionStat {
  count: number;
  errors: number;
  totalMs: number;
  maxMs: number;
}

const byAction = new Map<string, ActionStat>();
let actionsTotal = 0;
let actionsErrors = 0;
let actionsTotalMs = 0;

let gatewayOpenedTotal = 0;
let gatewayClosedTotal = 0;

let backupsTotal = 0;
let lastBackupAt: string | null = null;
let lastBackupBytes = 0;

// Últimos erros, só action + instante — sem mensagem (mensagens de erro
// podem ecoar entrada do usuário) e sem nenhum argumento.
const recentErrors: { ts: string; action: string }[] = [];
const RECENT_ERRORS_MAX = 20;

/** Registra uma action executada (chamado pelo handleAction em server.ts). */
export function recordAction(action: string, ms: number, ok: boolean): void {
  const stat = byAction.get(action) ?? { count: 0, errors: 0, totalMs: 0, maxMs: 0 };
  stat.count += 1;
  stat.totalMs += ms;
  if (ms > stat.maxMs) stat.maxMs = ms;
  if (!ok) stat.errors += 1;
  byAction.set(action, stat);
  actionsTotal += 1;
  actionsTotalMs += ms;
  if (!ok) {
    actionsErrors += 1;
    recentErrors.push({ ts: new Date().toISOString(), action });
    if (recentErrors.length > RECENT_ERRORS_MAX) recentErrors.shift();
  }
}

/**
 * Uma linha de log JSON por request do /actions. Só action, duração e
 * ok/erro — nunca args, token, senha ou segredo.
 * Exemplo: {"ts":"...","level":"info","event":"action","action":"getState","ms":12.4,"ok":true}
 */
export function logAction(action: string, ms: number, ok: boolean): void {
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: ok ? "info" : "warn",
      event: "action",
      action,
      ms: Math.round(ms * 100) / 100,
      ok,
    }),
  );
}

export function recordGatewayOpen(): void {
  gatewayOpenedTotal += 1;
}

export function recordGatewayClose(): void {
  gatewayClosedTotal += 1;
}

export function recordBackup(bytes: number): void {
  backupsTotal += 1;
  lastBackupAt = new Date().toISOString();
  lastBackupBytes = bytes;
}

/** Tamanho do arquivo do banco (DB_PATH) em bytes; null se não legível. */
export function dbSizeBytes(): number | null {
  try {
    return statSync(DB_PATH).size;
  } catch {
    return null;
  }
}

export interface MetricsSnapshot {
  ok: boolean;
  service: string;
  startedAt: string;
  uptimeSeconds: number;
  actions: {
    total: number;
    errors: number;
    avgMs: number;
    byAction: Record<string, { count: number; errors: number; avgMs: number; maxMs: number }>;
  };
  gateway: { connections: number; openedTotal: number; closedTotal: number };
  db: { file: string; bytes: number | null };
  backups: { total: number; lastAt: string | null; lastBytes: number };
  recentErrors: { ts: string; action: string }[];
}

export function getMetrics(): MetricsSnapshot {
  const byActionObj: MetricsSnapshot["actions"]["byAction"] = {};
  for (const [name, s] of [...byAction.entries()].sort((a, b) => b[1].count - a[1].count)) {
    byActionObj[name] = {
      count: s.count,
      errors: s.errors,
      avgMs: s.count > 0 ? Math.round((s.totalMs / s.count) * 100) / 100 : 0,
      maxMs: Math.round(s.maxMs * 100) / 100,
    };
  }
  return {
    ok: true,
    service: "FinFo",
    startedAt: new Date(startedAt).toISOString(),
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    actions: {
      total: actionsTotal,
      errors: actionsErrors,
      avgMs: actionsTotal > 0 ? Math.round((actionsTotalMs / actionsTotal) * 100) / 100 : 0,
      byAction: byActionObj,
    },
    gateway: {
      connections: gatewayConnectionCount(),
      openedTotal: gatewayOpenedTotal,
      closedTotal: gatewayClosedTotal,
    },
    db: { file: basename(DB_PATH), bytes: dbSizeBytes() },
    backups: { total: backupsTotal, lastAt: lastBackupAt, lastBytes: lastBackupBytes },
    recentErrors: [...recentErrors],
  };
}
