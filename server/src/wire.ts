// Formato leve das respostas de POST /actions para o cliente web.
//
// O cliente manda o cabeçalho x-finfo-wire: 1 e recebe:
//   - fotos como /media/<hash>.<ext> em vez de base64 no meio do JSON. Um
//     avatar GIF de 5 MB vinha de novo a cada atualização do estado; agora
//     o navegador baixa uma vez e guarda;
//   - x-finfo-etag com a versão da resposta. Mandando a versão de volta em
//     x-finfo-have, a resposta que não mudou vira um 204 sem corpo.
// Sem o cabeçalho (bots, testes, API), a resposta é a de sempre.
//
// As fotos continuam no banco: a pasta media-cache só tem cópias. O arquivo
// que ninguém recebeu nas últimas 24 h é apagado, então foto trocada ou
// mensagem apagada não fica no ar.
import { mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { DB_PATH } from "./db";

const MEDIA_DIR = join(dirname(DB_PATH), "media-cache");
const KEEP_MS = 24 * 60 * 60 * 1000;
/** Imagem menor que isto não compensa um pedido a mais. */
const INLINE_MAX = 2048;
const GZIP_MIN = 1400;
const DATA_URL = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/;
const MEDIA_PATH = /^\/media\/([0-9a-f]{64})\.(png|jpeg|webp|gif)$/;

const lastSent = new Map<string, number>();
/** Hash rápido do base64 -> nome do arquivo, para não refazer o SHA-256. */
const nameByDigest = new Map<string, string>();

function prune(): void {
  const limit = Date.now() - KEEP_MS;
  let names: string[] = [];
  try {
    names = readdirSync(MEDIA_DIR);
  } catch {
    return; // pasta ainda não existe
  }
  for (const name of names) {
    try {
      const path = join(MEDIA_DIR, name);
      if ((lastSent.get(name) ?? statSync(path).mtimeMs) > limit) continue;
      unlinkSync(path);
      lastSent.delete(name);
      for (const [digest, n] of nameByDigest) if (n === name) nameByDigest.delete(digest);
    } catch {
      /* já apagado */
    }
  }
}
prune();
setInterval(prune, 60 * 60 * 1000).unref();

async function toMediaUrl(dataUrl: string): Promise<string> {
  const digest = `${dataUrl.length}:${Bun.hash(dataUrl)}`;
  let name = nameByDigest.get(digest);
  if (!name) {
    const ext = DATA_URL.exec(dataUrl)![1]!.replace("jpg", "jpeg");
    const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
    name = `${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}.${ext}`;
    mkdirSync(MEDIA_DIR, { recursive: true });
    await Bun.write(join(MEDIA_DIR, name), bytes);
    nameByDigest.set(digest, name);
  }
  lastSent.set(name, Date.now());
  return `/media/${name}`;
}

async function fromMediaUrl(value: string): Promise<string> {
  const m = MEDIA_PATH.exec(value);
  if (!m) return value;
  const file = Bun.file(join(MEDIA_DIR, `${m[1]}.${m[2]}`));
  if (!(await file.exists())) return value;
  return `data:image/${m[2]};base64,${Buffer.from(await file.bytes()).toString("base64")}`;
}

/** Cópia do valor com cada texto trocado por `swap`; sem troca, o mesmo. */
async function mapStrings(value: unknown, match: (s: string) => boolean, swap: (s: string) => Promise<string>): Promise<unknown> {
  if (typeof value === "string") return match(value) ? swap(value) : value;
  if (Array.isArray(value)) {
    let out: unknown[] | null = null;
    for (let i = 0; i < value.length; i++) {
      const v = value[i];
      if (v === null || (typeof v !== "object" && typeof v !== "string")) continue;
      if (typeof v === "string" && !match(v)) continue;
      const next = await mapStrings(v, match, swap);
      if (next !== v) (out ??= [...value])[i] = next;
    }
    return out ?? value;
  }
  if (value && typeof value === "object") {
    let out: Record<string, unknown> | null = null;
    for (const [k, v] of Object.entries(value)) {
      if (v === null || (typeof v !== "object" && typeof v !== "string")) continue;
      if (typeof v === "string" && !match(v)) continue;
      const next = await mapStrings(v, match, swap);
      if (next !== v) (out ??= { ...(value as Record<string, unknown>) })[k] = next;
    }
    return out ?? value;
  }
  return value;
}

/** O cliente devolve ao servidor o que recebeu (ícone do servidor ao salvar,
 * por exemplo): o endereço volta a ser a foto antes da validação. */
export function restoreMedia(args: unknown): Promise<unknown> {
  return mapStrings(args, (s) => s.length < 90 && MEDIA_PATH.test(s), fromMediaUrl);
}

export function wantsWire(req: Request): boolean {
  return req.headers.get("x-finfo-wire") === "1";
}

export async function wireResponse(req: Request, action: string, data: unknown): Promise<Response> {
  // A exportação dos dados da conta sai completa, com as fotos dentro.
  const slim =
    action === "exportMyData" ? data : await mapStrings(data, (s) => s.length > INLINE_MAX && DATA_URL.test(s), toMediaUrl);
  const text = JSON.stringify({ data: slim });
  const etag = Bun.hash(text).toString(36);
  const headers: Record<string, string> = { "content-type": "application/json; charset=utf-8", "x-finfo-etag": etag };
  if (req.headers.get("x-finfo-have") === etag) return new Response(null, { status: 204, headers });
  if (text.length < GZIP_MIN || !/\bgzip\b/.test(req.headers.get("accept-encoding") ?? "")) {
    return new Response(text, { headers });
  }
  return new Response(Bun.gzipSync(Buffer.from(text), { level: 4 }), { headers: { ...headers, "content-encoding": "gzip" } });
}

export async function mediaResponse(pathname: string): Promise<Response> {
  const m = MEDIA_PATH.exec(pathname);
  const file = m ? Bun.file(join(MEDIA_DIR, `${m[1]}.${m[2]}`)) : null;
  if (!m || !file || !(await file.exists())) return new Response("Not found", { status: 404 });
  return new Response(file, {
    headers: {
      "content-type": `image/${m[2]}`,
      "cache-control": "private, max-age=604800, immutable",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
