use std::fs;
use std::path::{Path, PathBuf};
use tauri::{Emitter, Manager};

/// Reads a text file (UTF-8, tolerating a BOM).
#[tauri::command]
fn read_file(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| format!("No se pudo leer {path}: {e}"))?;
    let text = String::from_utf8_lossy(&bytes);
    Ok(text.strip_prefix('\u{feff}').unwrap_or(&text).to_string())
}

#[tauri::command]
fn write_file(path: String, contents: String) -> Result<(), String> {
    fs::write(&path, contents).map_err(|e| format!("No se pudo guardar {path}: {e}"))
}

/// Existing files among the command-line arguments, made absolute against `cwd`.
fn files_from_args(args: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .skip(1) // executable path
        .filter(|a| !a.starts_with('-'))
        .map(|a| {
            let p = PathBuf::from(&a);
            if p.is_absolute() { p } else { cwd.join(p) }
        })
        .filter(|p| p.is_file())
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

/// Files passed on the command line of the first launch (double-click on a .md, "Abrir con"…).
#[tauri::command]
fn initial_files() -> Vec<String> {
    let cwd = std::env::current_dir().unwrap_or_default();
    files_from_args(std::env::args(), &cwd)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must be registered first: a second launch hands its arguments to the running
        // instance (which opens them as tabs) and exits.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let files = files_from_args(args, Path::new(&cwd));
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
            // Empty list = the app was launched again without a file → new empty tab.
            let _ = app.emit_to("main", "open-files", files);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![read_file, write_file, initial_files])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
