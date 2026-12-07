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
