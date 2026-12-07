#!/usr/bin/env node
// repack-signed-installer.cjs — troca o instalador sem assinatura em dist/
// pelo instalador assinado pela SignPath e regenera os metadados do
// electron-updater a partir do arquivo ASSINADO, para o updater continuar
// funcionando.
//
// Uso (a partir de desktop-electron/):
//   node scripts/repack-signed-installer.cjs <pasta-do-assinado> [pasta-dist]
//
// - <pasta-do-assinado>: diretório onde a action da SignPath extraiu o
//   artefato assinado (contém exatamente um *.exe, com o mesmo nome do
//   instalador sem assinatura).
// - [pasta-dist]: diretório do build, padrão "dist".
//
// Passos:
//   1. Localiza o único *.exe em dist/ e o único *.exe na pasta do assinado;
//      falha se não houver exatamente um em cada, ou se os nomes diferirem.
//   2. Confere que o arquivo assinado é DIFERENTE do sem assinatura (a
//      assinatura muda os bytes); se for idêntico, aborta — o SignPath
//      provavelmente devolveu o arquivo original.
//   3. Substitui dist/<nome>.exe pelo arquivo assinado.
//   4. Regenera dist/<nome>.exe.blockmap com o buildBlockMap do
//      electron-builder (formato gzip, chunker padrão) — a MESMA chamada que
//      o electron-builder faz ao construir o instalador. O blockmap original
//      deste instalador também foi construído com o chunker padrão
//      (differentialPackage não está configurado, então não há regiões de
//      membro armazenado), então o blockmap regenerado é construído
//      exatamente como o original.
//   5. Reescreve dist/latest.yml com o sha512 (base64) e o tamanho do
//      arquivo assinado — nas duas ocorrências de sha512 (files[0] e
//      top-level) e na ocorrência de size (files[0]). version, url, path e
//      releaseDate ficam intactos.
//   6. Verificação final: latest.yml bate com o arquivo em disco e o
//      .blockmap é um JSON válido (gzip) com checksums.
//
// Qualquer falha aborta com exit code != 0 (e o workflow também falha,
// então nada é publicado com metadados errados).
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");

// O construtor de blockmap do próprio electron-builder (JS puro, sem
// binário nativo): mesma função que o electron-builder chama para gerar o
// .blockmap do instalador.
const { buildBlockMap } = require("app-builder-lib/out/targets/blockmap/blockmap");

function fail(message) {
  console.error(`repack-signed-installer: ERRO: ${message}`);
  process.exit(1);
}

// Procura o único *.exe num diretório (na raiz ou um nível abaixo — a
// action da SignPath extrai o artefato preservando o layout interno, que
// pode ser plano ou aninhado em um diretório).
function findSingleExe(dir, label) {
  if (!fs.existsSync(dir)) fail(`${label}: diretório não existe: ${dir}`);
  const found = [];
  const walk = (d, depth) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        if (depth < 1) walk(full, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".exe")) {
        found.push(full);
      }
    }
  };
  walk(dir, 0);
  if (found.length === 0) fail(`${label}: nenhum .exe encontrado em ${dir}`);
  if (found.length > 1) fail(`${label}: mais de um .exe em ${dir}: ${found.join(", ")}`);
  return found[0];
}

function sha512Base64(file) {
  return crypto.createHash("sha512").update(fs.readFileSync(file)).digest("base64");
}

async function main() {
  const [signedDir, distDir = "dist"] = process.argv.slice(2);
  if (!signedDir) {
    fail("uso: node scripts/repack-signed-installer.cjs <pasta-do-assinado> [pasta-dist]");
  }

  const unsignedExe = findSingleExe(distDir, "dist");
  const signedExe = findSingleExe(signedDir, "assinado");
  const exeName = path.basename(unsignedExe);
  if (path.basename(signedExe) !== exeName) {
    fail(`o instalador assinado tem outro nome (${path.basename(signedExe)}) — esperado ${exeName}`);
  }
  const blockmapPath = `${unsignedExe}.blockmap`;
  const latestYmlPath = path.join(distDir, "latest.yml");
  if (!fs.existsSync(latestYmlPath)) fail(`latest.yml não encontrado: ${latestYmlPath}`);
  if (!fs.existsSync(blockmapPath)) fail(`.blockmap original não encontrado: ${blockmapPath}`);

  const oldSha = sha512Base64(unsignedExe);
  const oldSize = fs.statSync(unsignedExe).size;
  const newSha = sha512Base64(signedExe);
  const newSize = fs.statSync(signedExe).size;
  console.log(`instalador: ${exeName}`);
  console.log(`  sem assinatura: size=${oldSize} sha512=${oldSha}`);
  console.log(`  assinado:       size=${newSize} sha512=${newSha}`);
  if (oldSha === newSha) {
    fail("o arquivo assinado é idêntico ao sem assinatura — a assinatura não foi aplicada (o SignPath devolveu o arquivo original?)");
  }

  // 1. Trocar o instalador em dist/ pelo assinado.
  fs.copyFileSync(signedExe, unsignedExe);
  console.log(`  substituído: ${unsignedExe}`);

  // 2. Regenerar o .blockmap a partir do arquivo assinado.
  const info = await buildBlockMap(unsignedExe, "gzip", blockmapPath);
  console.log(`  blockmap regenerado: ${blockmapPath} (${fs.statSync(blockmapPath).size} bytes, size=${info.size} sha512=${info.sha512})`);
  if (info.size !== newSize || info.sha512 !== newSha) {
    fail(`buildBlockMap devolveu size/sha512 diferentes do arquivo assinado (size=${info.size} sha512=${info.sha512})`);
  }

  // 3. Reescrever latest.yml com o sha512/tamanho do arquivo assinado.
  const text = fs.readFileSync(latestYmlPath, "utf8");
  if (!text.includes(`url: ${exeName}`) || !text.includes(`path: ${exeName}`)) {
    fail(`latest.yml não referencia o instalador ${exeName} (url/path divergentes)`);
  }
  let shaCount = 0;
  let sizeCount = 0;
  const out = text.split("\n").map((line) => {
    const sha = line.match(/^(\s*sha512:\s*).*$/);
    if (sha) {
      shaCount++;
      return `${sha[1]}${newSha}`;
    }
    const size = line.match(/^(\s*size:\s*)\d+\s*$/);
    if (size) {
      sizeCount++;
      return `${size[1]}${newSize}`;
    }
    return line;
  });
  if (shaCount !== 2) fail(`latest.yml: esperava 2 linhas sha512, encontrei ${shaCount}`);
  if (sizeCount !== 1) fail(`latest.yml: esperava 1 linha size, encontrei ${sizeCount}`);
  fs.writeFileSync(latestYmlPath, out.join("\n"));
  console.log(`  latest.yml atualizado: sha512=${newSha} size=${newSize}`);

  // 4. Verificação final.
  const yml = fs.readFileSync(latestYmlPath, "utf8");
  const finalSha = sha512Base64(unsignedExe);
  const finalSize = fs.statSync(unsignedExe).size;
  if (!yml.includes(newSha) || !yml.includes(String(newSize)) || finalSha !== newSha || finalSize !== newSize) {
    fail("verificação final falhou: latest.yml não bate com o instalador assinado");
  }
  const blockmap = JSON.parse(zlib.gunzipSync(fs.readFileSync(blockmapPath)).toString("utf8"));
  if (blockmap.version !== "2" || !blockmap.files || !blockmap.files[0] || !Array.isArray(blockmap.files[0].checksums) || blockmap.files[0].checksums.length === 0) {
    fail("verificação final falhou: .blockmap inválido ou sem checksums");
  }
  console.log(`  verificação final OK: blockmap v${blockmap.version} com ${blockmap.files[0].checksums.length} blocos; latest.yml confere com o instalador assinado.`);
}

main().catch((err) => fail(err && err.stack ? err.stack : String(err)));
