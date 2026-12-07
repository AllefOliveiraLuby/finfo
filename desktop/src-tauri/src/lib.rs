// FinFo desktop (Tauri 2) — biblioteca do app.
//
// O `main.rs` só chama `finfo_lib::run()`; o builder fica aqui, no padrão
// do template do Tauri 2 (o `Cargo.toml` declara `[lib] name = "finfo_lib"`).
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o FinFo");
}
