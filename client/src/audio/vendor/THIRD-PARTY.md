# Assets de terceiros — supressão de ruído RNNoise

Estes arquivos são **vendados** (copiados para o repo) e servidos pelo
próprio FinFo como assets do build (`client/dist/assets/`) — nenhuma
CDN em runtime. Origem: pacote npm `@sapphi-red/web-noise-suppressor`
**0.4.2**, arquivos `dist/rnnoise.wasm` e `dist/rnnoise_simd.wasm`,
copiados sem modificação em 2026-12-14. O processador AudioWorklet
(`../rnnoise.worklet.js`) é código nosso: chama o WASM direto (só 3
imports de `env`, stubados) em vez do processor do pacote, porque o
desenho exige medir a CPU por frame para o desligamento automático e
o processor do pacote não expõe essa medição.

Por que não compilar o Xiph aqui: a máquina de build não tem
Emscripten nem sysroot WASM, e compilar o RNNoise freestanding com
math própria arriscaria a qualidade do modelo. O pacote acima é
mantido, pequeno (wasm ~153 KB, SIMD ~157 KB) e
usa o build WASM do RNNoise do projeto shiguredo.

Licenças:

- `@sapphi-red/web-noise-suppressor` — **MIT**, Copyright (c) 2022
  翠 / green. Texto completo em `LICENSE-sapphi-red.txt` nesta pasta.
- `@shiguredo/rnnoise-wasm` 2022.2.0 (build WASM) — **Apache-2.0**,
  Shiguredo Inc.
- RNNoise (Xiph.Org / Jean-Marc Valin / Mozilla) — **BSD-3-Clause**:
  Copyright (c) 2021, Shiguredo Inc.; Copyright (c) 2017, Mozilla;
  Copyright (c) 2007-2017, Jean-Marc Valin; Copyright (c) 2005-2017,
  Xiph.Org Foundation; Copyright (c) 2003-2004, Mark Borgerding.
  Redistribution and use in source and binary forms, with or without
  modification, are permitted provided that the following conditions
  are met: (1) Redistributions of source code must retain the above
  copyright notice, this list of conditions and the following
  disclaimer. (2) Redistributions in binary form must reproduce the
  above copyright notice, this list of conditions and the following
  disclaimer in the documentation and/or other materials provided
  with the distribution. (3) Neither the name of the Xiph.Org
  Foundation nor the names of its contributors may be used to endorse
  or promote products derived from this software without specific
  prior written permission. THIS SOFTWARE IS PROVIDED BY THE
  COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR
  IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
  WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
  ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR
  CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
  SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
  LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF
  USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
  ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
  OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT
  OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF
  SUCH DAMAGE.

SHA-256 dos arquivos vendados (conferir ao atualizar o pacote):

- `rnnoise.wasm` — 8b60a2ab88fdae2d1a9f940249d0eb072f28ba8e796f7304347b4e07839c8853
- `rnnoise_simd.wasm` — 378fd17c294db15ee4e818ba5ef072242a21c8ad7445b483f7f46d7dc4f2c253
