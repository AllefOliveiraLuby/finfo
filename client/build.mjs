// Build standalone do cliente FinFo (Bun.build + Tailwind), sem o SDK Hatch.
//
// Compila client/index.html para client/dist/. O ajuste de prefixo dos
// assets (./<f> -> /assets/<f>) é o mesmo que o build do espaço fazia:
// o Bun emite a URL do asset importado sem o prefixo assets/.
//
// O prefixo é ABSOLUTO (/assets/...) e não relativo (./assets/...):
// caminhos relativos quebram em rotas aninhadas como /invite/FNF-...,
// onde ./assets/... vira /invite/assets/... (404) e a página abre em
// branco — o JS nem carrega. Com /assets/... o app funciona em qualquer
// rota. Os chunks de import() dinâmico continuam relativos (./chunk.js),
// porque resolvem contra o próprio módulo em /assets/, onde já estão.
import tailwindPlugin from "bun-plugin-tailwind";
import { basename } from "node:path";
import { rmSync } from "node:fs";

// Limpa o dist para não sobrar chunk velho de builds anteriores.
rmSync("./client/dist", { recursive: true, force: true });

const result = await Bun.build({
  entrypoints: ["./client/index.html"],
  outdir: "./client/dist",
  minify: true,
  splitting: true, // import() dinâmico (ex.: LiveKit) vira chunk separado
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  naming: {
    asset: "assets/[name]-[hash].[ext]",
    chunk: "assets/[name]-[hash].[ext]",
    entry: "[name].[ext]",
  },
  plugins: [tailwindPlugin],
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  throw new Error("build do cliente falhou; ver os erros acima");
}

const assetFiles = result.outputs.map((output) => basename(output.path));
for (const output of result.outputs) {
  if (!/\.(js|css|html)$/.test(output.path)) continue;
  let text = await output.text();
  let changed = false;
  for (const name of assetFiles) {
    // O Bun emite o asset de duas formas: nua (./<nome>, no JS) e já com
    // o prefixo (./assets/<nome>, no HTML). As duas viram absolutas.
    // A lista cobre TODOS os arquivos emitidos (assets, chunks e
    // entrypoints): o JS de entrada não é kind "asset", então filtrar
    // só por asset deixava o <script> do index.html relativo.
    for (const form of [`./assets/${name}`, `./${name}`]) {
      if (text.includes(form)) {
        text = text.split(form).join(`/assets/${name}`);
        changed = true;
      }
    }
  }
  if (changed) await Bun.write(output.path, text);
}

// O script de entrada importa outros arquivos: anuncia todos no HTML para o
// navegador baixar de uma vez, e não um depois do outro.
const jsOutputs = new Map(result.outputs.filter((o) => o.path.endsWith(".js")).map((o) => [`/assets/${basename(o.path)}`, o.path]));
const html = result.outputs.find((o) => o.path.endsWith("index.html"));
if (html) {
  const page = await Bun.file(html.path).text();
  const entry = page.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  const needed = new Set(entry ? [entry] : []);
  for (const url of needed) {
    const code = await Bun.file(jsOutputs.get(url)).text();
    for (const [, dep] of code.matchAll(/(?:from|import)\s*"(?:\.\/|\/assets\/)([^"]+\.js)"/g)) {
      if (jsOutputs.has(`/assets/${dep}`)) needed.add(`/assets/${dep}`);
    }
  }
  needed.delete(entry);
  const links = [...needed].map((url) => `<link rel="modulepreload" crossorigin href="${url}">`).join("");
  await Bun.write(html.path, page.replace('<script type="module"', `${links}<script type="module"`));
}

console.log("Cliente FinFo compilado em client/dist/");
