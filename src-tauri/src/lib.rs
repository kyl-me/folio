pub mod commands;
pub mod db;
pub mod error;
pub mod http_proxy;
pub mod models;
pub mod retrieval;
pub mod storage;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let data_dir = storage::resolve_data_dir(app.handle());
            let storage = storage::Storage::new(data_dir)?;
            let database = db::Database::open(&storage.data_dir.join("folio.db"))?;
            storage::load_settings(&storage.data_dir)?;
            app.manage(storage);
            app.manage(database);
            app.manage(http_proxy::HttpProxy::new()?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_storage_stats, commands::get_settings, commands::save_settings,
            commands::export_text_file, commands::list_books, commands::get_book,
            commands::import_book, commands::import_books, commands::scan_directory_for_books,
            commands::update_book_metadata, commands::save_book_cover, commands::delete_book,
            commands::read_book_bytes, commands::read_cover_data_url, commands::mark_book_opened,
            commands::get_reading_progress, commands::save_reading_progress, commands::list_annotations,
            commands::upsert_annotation, commands::delete_annotation, commands::list_kbs,
            commands::get_kb, commands::create_kb, commands::update_kb, commands::delete_kb,
            commands::list_kb_documents, commands::list_book_kbs, commands::upsert_kb_doc_status,
            commands::toggle_kb_document, commands::delete_kb_document, commands::list_kb_segments,
            commands::toggle_kb_segment, commands::update_kb_segment_content, commands::delete_kb_segment,
            commands::commit_indexed_book, commands::lookup_embedding_cache, commands::store_embedding_cache,
            commands::section_chunk_bounds, commands::hybrid_search, commands::record_hit_test, commands::list_hit_tests,
            commands::list_qa_sessions, commands::create_qa_session, commands::rename_qa_session,
            commands::update_qa_session_spoiler, commands::delete_qa_session, commands::list_qa_messages,
            commands::append_qa_message, commands::http_proxy_request, commands::http_proxy_stream,
            commands::http_proxy_cancel,
        ])
        .run(tauri::generate_context!())
        .expect("启动 Folio 失败");
}
