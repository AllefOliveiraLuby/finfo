// Extrai o uninstaller de um instalador NSIS sem rodar o Wine.
//
// O electron-builder, no Linux, roda o instalador gerado sob o Wine só
// para que ele escreva o uninstaller (WriteUninstaller). O mesmo
// resultado pode ser obtido sem executar nada: o uninstaller já está
// embutido no instalador, e o próprio electron-builder tem o extrator
// em JS (UninstallerReader — é o que ele usa no macOS).
// Uso: node extract-uninstaller.js <instalador.exe>
"use strict";

const { UninstallerReader } = require("app-builder-lib/out/targets/nsis/nsisUtil.js");
const path = require("node:path");

const installerPath = process.argv[2];
if (!installerPath) {
  console.error("uso: node extract-uninstaller.js <instalador.exe>");
  process.exit(2);
}

// Mesmo nome que o electron-builder calcula em
// NsisTarget.computeScriptAndSignUninstaller.
const uninstallerPath = path.join(
  path.dirname(installerPath),
  `${path.basename(installerPath, "exe")}__uninstaller.exe`,
);

UninstallerReader.exec(installerPath, uninstallerPath)
  .then(() => {
    console.log(`[fake-wine] uninstaller extraído: ${uninstallerPath}`);
  })
  .catch((err) => {
    console.error(`[fake-wine] falha ao extrair o uninstaller: ${err.message}`);
    process.exit(1);
  });
