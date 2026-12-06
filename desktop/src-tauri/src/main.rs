// FinFo desktop (Tauri 2): janela nativa que carrega o FinFo hospedado.
//
// A URL do servidor está em tauri.conf.json > app.windows[0].url. Para
// apontar para outro endereço, rode `desktop/build.sh <url>` ou edite a
// config e recompile. O microfone e a tela usam o WebView2 (Windows 10/11
// já trazem ele); a primeira vez que entrar na voz, o Windows pede a
// permissão do microfone — igual ao Chrome.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o FinFo");
}
