use crate::{db::Database, error::AppError, http_proxy::HttpProxy, models::*, retrieval, storage::{self, Storage}};
use std::{fs, path::Path};
use tauri::{ipc::{Channel, Response}, State};

type AppResult<T> = Result<T,AppError>;
fn lock_files(storage: &Storage) -> AppResult<std::sync::MutexGuard<'_,()>> {
    storage.file_lock.lock().map_err(|_| AppError::Message("文件存储锁已损坏".into()))
}
#[tauri::command]
pub fn get_storage_stats(db: State<'_,Database>, storage: State<'_,Storage>) -> AppResult<StorageStats> { storage::get_storage_stats(&db,&storage.data_dir) }
#[tauri::command]
pub fn get_settings(storage: State<'_,Storage>) -> AppResult<AppSettings> { let _guard = lock_files(&storage)?; storage::load_settings(&storage.data_dir) }
#[tauri::command]
pub fn save_settings(storage: State<'_,Storage>, settings: AppSettings) -> AppResult<AppSettings> {
    let _guard = lock_files(&storage)?; storage::save_settings(&storage.data_dir,&settings)?; Ok(settings)
}
#[tauri::command]
pub fn export_text_file(path: String, content: String) -> AppResult<()> { fs::write(path,content)?; Ok(()) }
#[tauri::command]
pub fn list_books(db: State<'_,Database>) -> AppResult<Vec<Book>> { db.list_books() }
#[tauri::command]
pub fn get_book(db: State<'_,Database>, hash: String) -> AppResult<Option<Book>> { db.get_book(&hash) }
#[tauri::command]
pub fn import_book(db: State<'_,Database>, storage: State<'_,Storage>, source_path: String) -> AppResult<ImportBookResult> {
    let _guard = lock_files(&storage)?; storage::import_book(&db,&storage.data_dir,Path::new(&source_path))
}
#[tauri::command]
pub fn import_books(db: State<'_,Database>, storage: State<'_,Storage>, source_paths: Vec<String>) -> AppResult<Vec<ImportBookResult>> {
    let _guard = lock_files(&storage)?;
    source_paths.iter().map(|path| storage::import_book(&db,&storage.data_dir,Path::new(path))).collect()
}
#[tauri::command]
pub fn scan_directory_for_books(dir_path: String) -> AppResult<Vec<ScannedBookFile>> { storage::scan_directory_for_books(Path::new(&dir_path)) }
#[tauri::command]
pub fn update_book_metadata(db: State<'_,Database>, hash: String, patch: BookMetadataPatch) -> AppResult<Book> { db.update_book_metadata(&hash,patch) }
#[tauri::command]
pub fn save_book_cover(db: State<'_,Database>, storage: State<'_,Storage>, hash: String, image_base64: String) -> AppResult<Book> {
    let _guard = lock_files(&storage)?;
    db.get_book(&hash)?.ok_or_else(|| AppError::not_found("图书"))?;
    storage::save_cover_from_base64(&storage.data_dir,&hash,&image_base64)?; db.set_book_cover(&hash)
}
#[tauri::command]
pub fn delete_book(db: State<'_,Database>, storage: State<'_,Storage>, hash: String) -> AppResult<()> {
    let _guard = lock_files(&storage)?;
    if let Some(book) = db.get_book(&hash)? {
        let path = storage::book_path(&storage.data_dir,&book)?;
        let mut staged = Vec::new();
        for original in [path,storage.data_dir.join("covers").join(format!("{hash}.jpg"))] {
            let temporary = original.with_extension(format!("{}.deleting",uuid::Uuid::new_v4()));
            match fs::rename(&original,&temporary) {
                Ok(()) => staged.push((original,temporary)),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {},
                Err(error) => {
                    for (original,temporary) in staged { fs::rename(temporary,original)?; }
                    return Err(error.into());
                },
            }
        }
        if let Err(error) = db.delete_book(&hash) {
            for (original,temporary) in staged { fs::rename(temporary,original)?; }
            return Err(error);
        }
        for (_,temporary) in staged { fs::remove_file(temporary)?; }
    }
    Ok(())
}
#[tauri::command]
pub fn read_book_bytes(db: State<'_,Database>, storage: State<'_,Storage>, hash: String) -> AppResult<Response> {
    let _guard = lock_files(&storage)?;
    let book = db.get_book(&hash)?.ok_or_else(|| AppError::not_found("图书"))?;
    Ok(Response::new(fs::read(storage::book_path(&storage.data_dir,&book)?)?))
}
#[tauri::command]
pub fn read_cover_data_url(storage: State<'_,Storage>, hash: String) -> AppResult<Option<String>> { storage::read_cover_data_url(&storage.data_dir,&hash) }
#[tauri::command]
pub fn mark_book_opened(db: State<'_,Database>, hash: String) -> AppResult<Book> { db.mark_book_opened(&hash) }
#[tauri::command]
pub fn get_reading_progress(db: State<'_,Database>, book_hash: String) -> AppResult<Option<ReadingProgress>> { db.get_reading_progress(&book_hash) }
#[tauri::command]
pub fn save_reading_progress(db: State<'_,Database>, progress: ReadingProgress) -> AppResult<()> { db.save_reading_progress(&progress) }
#[tauri::command]
pub fn list_annotations(db: State<'_,Database>, book_hash: String) -> AppResult<Vec<BookAnnotation>> { db.list_annotations(&book_hash) }
#[tauri::command]
pub fn upsert_annotation(db: State<'_,Database>, annotation: BookAnnotation) -> AppResult<BookAnnotation> { db.upsert_annotation(annotation) }
#[tauri::command]
pub fn delete_annotation(db: State<'_,Database>, id: String) -> AppResult<()> { db.delete_annotation(&id) }
#[tauri::command]
pub fn list_kbs(db: State<'_,Database>) -> AppResult<Vec<KnowledgeBase>> { db.list_kbs() }
#[tauri::command]
pub fn get_kb(db: State<'_,Database>, id: String) -> AppResult<Option<KnowledgeBase>> { db.get_kb(&id) }
#[tauri::command]
pub fn create_kb(db: State<'_,Database>, input: CreateKbInput) -> AppResult<KnowledgeBase> { db.create_kb(input) }
#[tauri::command]
pub fn update_kb(db: State<'_,Database>, id: String, input: UpdateKbInput) -> AppResult<KnowledgeBase> { db.update_kb(&id,input) }
#[tauri::command]
pub fn delete_kb(db: State<'_,Database>, id: String) -> AppResult<()> { db.delete_kb(&id) }
#[tauri::command]
pub fn list_kb_documents(db: State<'_,Database>, kb_id: String) -> AppResult<Vec<KbDocument>> { db.list_kb_documents(&kb_id) }
#[tauri::command]
pub fn list_book_kbs(db: State<'_,Database>, book_hash: String) -> AppResult<Vec<KbDocument>> { db.list_book_kbs(&book_hash) }
#[tauri::command]
pub fn upsert_kb_doc_status(db: State<'_,Database>, input: UpsertKbDocStatusInput) -> AppResult<KbDocument> { db.upsert_kb_doc_status(input) }
#[tauri::command]
pub fn toggle_kb_document(db: State<'_,Database>, doc_id: String, enabled: bool) -> AppResult<KbDocument> { db.toggle_kb_document(&doc_id,enabled) }
#[tauri::command]
pub fn delete_kb_document(db: State<'_,Database>, doc_id: String) -> AppResult<()> { db.delete_kb_document(&doc_id) }
#[tauri::command]
pub fn list_kb_segments(db: State<'_,Database>, doc_id: String, search: Option<String>, enabled_only: Option<bool>, page: Option<usize>, page_size: Option<usize>) -> AppResult<SegmentPage> {
    db.list_kb_segments(&doc_id,search.as_deref(),enabled_only,page,page_size)
}
#[tauri::command]
pub fn toggle_kb_segment(db: State<'_,Database>, segment_id: String, enabled: bool) -> AppResult<KbSegment> { db.toggle_kb_segment(&segment_id,enabled) }
#[tauri::command]
pub fn update_kb_segment_content(db: State<'_,Database>, segment_id: String, content: String) -> AppResult<KbSegment> { db.update_kb_segment_content(&segment_id,content) }
#[tauri::command]
pub fn delete_kb_segment(db: State<'_,Database>, segment_id: String) -> AppResult<()> { db.delete_kb_segment(&segment_id) }
#[tauri::command]
pub fn commit_indexed_book(db: State<'_,Database>, input: CommitIndexedBookInput) -> AppResult<KbDocument> { db.commit_indexed_book(input) }
#[tauri::command]
pub fn lookup_embedding_cache(db: State<'_,Database>, model_key: String, input_type: String, text_hashes: Vec<String>) -> AppResult<Vec<CachedEmbeddingItem>> {
    db.lookup_embedding_cache(&model_key,&input_type,&text_hashes)
}
#[tauri::command]
pub fn store_embedding_cache(db: State<'_,Database>, model_key: String, input_type: String, dim: usize, items: Vec<StoreEmbeddingCacheItem>) -> AppResult<()> {
    db.store_embedding_cache(&model_key,&input_type,dim,&items)
}
#[tauri::command]
pub fn section_chunk_bounds(db: State<'_, Database>, kb_id: String, book_hash: String, section_index: i64) -> AppResult<Vec<(i64, String, String)>> {
    let conn = db.lock()?;
    let mut statement = conn.prepare(
        "SELECT position_index, json_extract(data, '$.startCfi'), json_extract(data, '$.endCfi')
         FROM kb_chunks WHERE kb_id=?1 AND book_hash=?2 AND section_index=?3 ORDER BY position_index"
    )?;
    let rows = statement.query_map(rusqlite::params![kb_id, book_hash, section_index], |row| {
        Ok((row.get(0)?, row.get(1)?, row.get(2)?))
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}
#[tauri::command]
pub fn hybrid_search(db: State<'_,Database>, input: HybridSearchInput) -> AppResult<HybridSearchOutput> { retrieval::hybrid_search(&db,input) }
#[tauri::command]
pub fn record_hit_test(db: State<'_,Database>, input: RecordHitTestInput) -> AppResult<HitTestRecord> { db.record_hit_test(input) }
#[tauri::command]
pub fn list_hit_tests(db: State<'_,Database>, kb_id: String, limit: Option<usize>) -> AppResult<Vec<HitTestRecord>> { db.list_hit_tests(&kb_id,limit.unwrap_or(30)) }
#[tauri::command]
pub fn list_qa_sessions(db: State<'_,Database>, kb_id: Option<String>, book_hash: Option<String>) -> AppResult<Vec<QaSession>> { db.list_qa_sessions(kb_id.as_deref(),book_hash.as_deref()) }
#[tauri::command]
pub fn create_qa_session(db: State<'_,Database>, input: CreateQaSessionInput) -> AppResult<QaSession> { db.create_qa_session(input) }
#[tauri::command]
pub fn rename_qa_session(db: State<'_,Database>, session_id: String, title: String) -> AppResult<QaSession> { db.update_qa_session(&session_id,Some(title),None) }
#[tauri::command]
pub fn update_qa_session_spoiler(db: State<'_,Database>, session_id: String, spoiler_free: bool) -> AppResult<QaSession> { db.update_qa_session(&session_id,None,Some(spoiler_free)) }
#[tauri::command]
pub fn delete_qa_session(db: State<'_,Database>, session_id: String) -> AppResult<()> { db.delete_qa_session(&session_id) }
#[tauri::command]
pub fn list_qa_messages(db: State<'_,Database>, session_id: String) -> AppResult<Vec<QaMessage>> { db.list_qa_messages(&session_id) }
#[tauri::command]
pub fn append_qa_message(db: State<'_,Database>, input: AppendQaMessageInput) -> AppResult<QaMessage> { db.append_qa_message(input) }
#[tauri::command]
pub async fn http_proxy_request(proxy: State<'_,HttpProxy>, request: HttpProxyRequest) -> AppResult<HttpProxyResponse> { proxy.execute(request).await }
#[tauri::command]
pub async fn http_proxy_stream(proxy: State<'_,HttpProxy>, request: HttpProxyRequest, on_event: Channel<HttpStreamEvent>) -> AppResult<()> { proxy.stream(request,on_event).await }
#[tauri::command]
pub fn http_proxy_cancel(proxy: State<'_,HttpProxy>, request_id: String) -> AppResult<()> { proxy.cancel(&request_id) }
