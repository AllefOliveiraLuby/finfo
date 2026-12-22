// Sons de voz do FinFo: os arquivos de áudio importados pelo cliente
// (o som de entrada estilo Divine e o de saída estilo Chaos) viram
// assets do build (client/dist/assets/) e são tocados com <audio>.
declare module "*.mp3" {
  const url: string;
  export default url;
}
declare module "*.wav" {
  const url: string;
  export default url;
}
// Avatares padrão (client/src/avatars/*.svg): importados pelo cliente,
// viram assets do build e são resolvidos por resolveAvatarUrl.
declare module "*.svg" {
  const url: string;
  export default url;
}
// Banners animados da loja (client/src/banners/*.gif): importados pelo
// cliente em banner-shop.tsx, viram assets do build (client/dist/assets/).
declare module "*.gif" {
  const url: string;
  export default url;
}
// Supressão de ruído RNNoise (client/src/audio/): o WASM vendado e os
// processors de AudioWorklet viram assets do build e são carregados
// por URL absoluta do próprio FinFo — nada de CDN em runtime.
declare module "*.wasm" {
  const url: string;
  export default url;
}
declare module "*.worklet.js" {
  const url: string;
  export default url;
}
// Imagens da página pública (client/src/landing/*.png): screenshots do
// app importados pelo cliente, viram assets do build.
declare module "*.png" {
  const url: string;
  export default url;
}
