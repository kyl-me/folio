// Always build as a GUI-subsystem executable so double-clicking never opens a console window.
// `tauri dev` still shows logs because the dev runner pipes stdout/stderr.
#![windows_subsystem = "windows"]

fn main() {
    folio_lib::run();
}
