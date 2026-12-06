// Build standalone do cliente FinFo (Bun.build + Tailwind), sem o SDK Hatch.
//
// Compila client/index.html para client/dist/. O ajuste de prefixo dos
// assets (./<f> -> ./assets/<f>) é o mesmo que o build do espaço fazia:
// o Bun emite a URL do asset importado sem o prefixo assets/.
import tailwindPlugin from "bun-plugin-tailwind";
import { basename } from "node:path";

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

const assetFiles = result.outputs
  .filter((output) => output.kind === "asset")
  .map((output) => basename(output.path));
for (const output of result.outputs) {
  if (!/\.(js|css|html)$/.test(output.path)) continue;
  let text = await output.text();
  let changed = false;
  for (const name of assetFiles) {
    const bare = `./${name}`;
    if (text.includes(bare)) {
      text = text.split(bare).join(`./assets/${name}`);
      changed = true;
    }
  }
  if (changed) await Bun.write(output.path, text);
}

console.log("Cliente FinFo compilado em client/dist/");
