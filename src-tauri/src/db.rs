use crate::{error::AppError, models::*};
use rusqlite::{params, Connection, OptionalExtension, Params};
use serde::{de::DeserializeOwned, Serialize};
use std::{path::Path, sync::{Mutex, MutexGuard}, time::Duration};

pub struct Database { connection: Mutex<Connection> }
pub fn now() -> i64 { chrono::Utc::now().timestamp_millis() }
pub fn new_id() -> String { uuid::Uuid::new_v4().to_string() }
pub fn json<T: Serialize>(value: &T) -> Result<String, AppError> { Ok(serde_json::to_string(value)?) }
pub fn read_json<T: DeserializeOwned>(row: &rusqlite::Row<'_>, col: usize) -> rusqlite::Result<T> {
    let value: String = row.get(col)?;
    serde_json::from_str(&value).map_err(|e| rusqlite::Error::FromSqlConversionFailure(col, rusqlite::types::Type::Text, Box::new(e)))
}
pub fn query_list<T: DeserializeOwned, P: Params>(conn: &Connection, sql: &str, params: P) -> Result<Vec<T>, AppError> {
    let mut statement = conn.prepare(sql)?;
    let rows = statement.query_map(params, |row| read_json(row, 0))?;
    let values = rows.collect::<Result<Vec<_>, _>>()?;
    Ok(values)
}
pub fn query_one<T: DeserializeOwned, P: Params>(conn: &Connection, sql: &str, params: P) -> Result<Option<T>, AppError> {
    Ok(conn.query_row(sql, params, |row| read_json(row, 0)).optional()?)
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, AppError> { Self::from_connection(Connection::open(path)?) }
    pub fn from_connection(connection: Connection) -> Result<Self, AppError> {
        connection.busy_timeout(Duration::from_millis(5000))?;
        connection.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
            CREATE TABLE IF NOT EXISTS books (hash TEXT PRIMARY KEY, data TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS reading_progress (book_hash TEXT PRIMARY KEY REFERENCES books(hash) ON DELETE CASCADE, data TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS annotations (id TEXT PRIMARY KEY, book_hash TEXT NOT NULL REFERENCES books(hash) ON DELETE CASCADE, data TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS annotations_book ON annotations(book_hash);
            CREATE TABLE IF NOT EXISTS knowledge_bases (id TEXT PRIMARY KEY, data TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS kb_documents (
                id TEXT PRIMARY KEY, kb_id TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
                book_hash TEXT NOT NULL REFERENCES books(hash) ON DELETE CASCADE, enabled INTEGER NOT NULL DEFAULT 1,
                status TEXT NOT NULL, segment_count INTEGER NOT NULL DEFAULT 0, chunk_count INTEGER NOT NULL DEFAULT 0,
                token_count INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL, UNIQUE(kb_id,book_hash));
            CREATE INDEX IF NOT EXISTS kb_documents_book ON kb_documents(kb_id,book_hash);
            CREATE TABLE IF NOT EXISTS kb_segments (
                id TEXT PRIMARY KEY, kb_id TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
                doc_id TEXT NOT NULL REFERENCES kb_documents(id) ON DELETE CASCADE,
                book_hash TEXT NOT NULL, section_index INTEGER NOT NULL, position_index INTEGER NOT NULL,
                chapter_title TEXT NOT NULL, content TEXT NOT NULL, token_count INTEGER NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1, data TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS kb_segments_doc_position ON kb_segments(doc_id,position_index);
            CREATE INDEX IF NOT EXISTS kb_segments_kb_position ON kb_segments(kb_id,position_index);
            CREATE TABLE IF NOT EXISTS kb_chunks (
                id TEXT PRIMARY KEY, segment_id TEXT NOT NULL REFERENCES kb_segments(id) ON DELETE CASCADE,
                kb_id TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
                doc_id TEXT NOT NULL REFERENCES kb_documents(id) ON DELETE CASCADE,
                book_hash TEXT NOT NULL, section_index INTEGER NOT NULL, position_index INTEGER NOT NULL,
                content TEXT NOT NULL, token_count INTEGER NOT NULL, data TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS kb_chunks_doc_position ON kb_chunks(doc_id,position_index);
            CREATE INDEX IF NOT EXISTS kb_chunks_kb_position ON kb_chunks(kb_id,position_index);
            CREATE INDEX IF NOT EXISTS kb_chunks_segment ON kb_chunks(segment_id);
            CREATE VIRTUAL TABLE IF NOT EXISTS kb_chunks_fts USING fts5(chunk_id UNINDEXED,kb_id UNINDEXED,doc_id UNINDEXED,search_text,tokenize='unicode61');
            CREATE TABLE IF NOT EXISTS kb_chunk_embeddings (
                chunk_id TEXT NOT NULL REFERENCES kb_chunks(id) ON DELETE CASCADE,
                model_key TEXT NOT NULL, dim INTEGER NOT NULL, vector BLOB NOT NULL, PRIMARY KEY(chunk_id,model_key));
            CREATE INDEX IF NOT EXISTS kb_embeddings_model ON kb_chunk_embeddings(model_key);
            CREATE TABLE IF NOT EXISTS embedding_cache (
                model_key TEXT NOT NULL,input_type TEXT NOT NULL,text_hash TEXT NOT NULL,dim INTEGER NOT NULL,
                vector BLOB NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(model_key,input_type,text_hash));
            CREATE INDEX IF NOT EXISTS embedding_cache_model ON embedding_cache(model_key);
            CREATE TABLE IF NOT EXISTS hit_test_records (id TEXT PRIMARY KEY,kb_id TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,created_at INTEGER NOT NULL,data TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS qa_sessions (
                id TEXT PRIMARY KEY,kb_id TEXT REFERENCES knowledge_bases(id) ON DELETE SET NULL,
                book_hash TEXT REFERENCES books(hash) ON DELETE SET NULL,updated_at INTEGER NOT NULL,data TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS qa_messages (id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES qa_sessions(id) ON DELETE CASCADE,created_at INTEGER NOT NULL,data TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS qa_messages_session ON qa_messages(session_id,created_at);")?;
        Ok(Self { connection: Mutex::new(connection) })
    }
    pub fn lock(&self) -> Result<MutexGuard<'_, Connection>, AppError> {
        self.connection.lock().map_err(|_| AppError::Message("数据库锁已损坏".into()))
    }
    pub fn list_books(&self) -> Result<Vec<Book>, AppError> {
        let conn = self.lock()?;
        let mut books: Vec<Book> = query_list(&conn, "SELECT data FROM books", [])?;
        books.sort_by_key(|book| std::cmp::Reverse(book.added_at));
        Ok(books)
    }
    pub fn get_book(&self, hash: &str) -> Result<Option<Book>, AppError> { query_one(&*self.lock()?, "SELECT data FROM books WHERE hash=?1", [hash]) }
    pub fn put_book(&self, book: &Book) -> Result<(), AppError> {
        self.lock()?.execute("INSERT INTO books(hash,data) VALUES(?1,?2) ON CONFLICT(hash) DO UPDATE SET data=excluded.data", params![book.hash,json(book)?])?;
        Ok(())
    }
    pub fn update_book_metadata(&self, hash: &str, patch: BookMetadataPatch) -> Result<Book, AppError> {
        let conn = self.lock()?;
        let mut book: Book = query_one(&conn,"SELECT data FROM books WHERE hash=?1",[hash])?.ok_or_else(|| AppError::not_found("图书"))?;
        if let Some(v) = patch.title { book.title = v; }
        if let Some(v) = patch.author { book.author = v; }
        if let Some(v) = patch.description { book.description = Some(v); }
        if let Some(v) = patch.language { book.language = Some(v); }
        if let Some(v) = patch.publisher { book.publisher = Some(v); }
        if let Some(v) = patch.tags { book.tags = v; }
        if let Some(v) = patch.status { book.status = v; }
        book.updated_at = now();
        conn.execute("UPDATE books SET data=?2 WHERE hash=?1",params![hash,json(&book)?])?;
        Ok(book)
    }
    pub fn mark_book_opened(&self, hash: &str) -> Result<Book, AppError> {
        let conn = self.lock()?;
        let mut book: Book = query_one(&conn,"SELECT data FROM books WHERE hash=?1",[hash])?.ok_or_else(|| AppError::not_found("图书"))?;
        book.last_opened_at = Some(now()); book.updated_at = now();
        if book.status == ReadingStatus::Unread { book.status = ReadingStatus::Reading; }
        conn.execute("UPDATE books SET data=?2 WHERE hash=?1",params![hash,json(&book)?])?;
        Ok(book)
    }
    pub fn set_book_cover(&self, hash: &str) -> Result<Book, AppError> {
        let conn = self.lock()?;
        let mut book: Book = query_one(&conn,"SELECT data FROM books WHERE hash=?1",[hash])?.ok_or_else(|| AppError::not_found("图书"))?;
        book.has_cover = true; book.updated_at = now();
        conn.execute("UPDATE books SET data=?2 WHERE hash=?1",params![hash,json(&book)?])?;
        Ok(book)
    }
    pub fn delete_book(&self, hash: &str) -> Result<(), AppError> {
        let mut conn = self.lock()?; let tx = conn.transaction()?;
        tx.execute("DELETE FROM kb_chunks_fts WHERE chunk_id IN (SELECT id FROM kb_chunks WHERE book_hash=?1)",[hash])?;
        let sessions: Vec<QaSession> = query_list(&tx,"SELECT data FROM qa_sessions WHERE book_hash=?1",[hash])?;
        for mut session in sessions { session.book_hash = None; tx.execute("UPDATE qa_sessions SET data=?2 WHERE id=?1",params![session.id,json(&session)?])?; }
        tx.execute("DELETE FROM books WHERE hash=?1",[hash])?;
        tx.commit()?; Ok(())
    }
    pub fn get_reading_progress(&self, book_hash: &str) -> Result<Option<ReadingProgress>, AppError> {
        query_one(&*self.lock()?,"SELECT data FROM reading_progress WHERE book_hash=?1",[book_hash])
    }
    pub fn save_reading_progress(&self, progress: &ReadingProgress) -> Result<(), AppError> {
        let mut conn = self.lock()?; let tx = conn.transaction()?;
        let mut book: Book = query_one(&tx,"SELECT data FROM books WHERE hash=?1",[&progress.book_hash])?.ok_or_else(|| AppError::not_found("图书"))?;
        tx.execute("INSERT INTO reading_progress(book_hash,data) VALUES(?1,?2) ON CONFLICT(book_hash) DO UPDATE SET data=excluded.data",params![progress.book_hash,json(progress)?])?;
        book.progress = progress.fraction.clamp(0.0,1.0); book.last_location = Some(progress.cfi.clone());
        book.last_chapter = progress.chapter_title.clone(); book.updated_at = progress.updated_at;
        if book.progress >= 0.999 { book.status = ReadingStatus::Finished; }
        else if book.status == ReadingStatus::Unread { book.status = ReadingStatus::Reading; }
        tx.execute("UPDATE books SET data=?2 WHERE hash=?1",params![book.hash,json(&book)?])?;
        tx.commit()?; Ok(())
    }
    pub fn list_annotations(&self, book_hash: &str) -> Result<Vec<BookAnnotation>, AppError> {
        query_list(&*self.lock()?,"SELECT data FROM annotations WHERE book_hash=?1 ORDER BY json_extract(data,'$.createdAt')",[book_hash])
    }
    pub fn upsert_annotation(&self, annotation: BookAnnotation) -> Result<BookAnnotation, AppError> {
        self.lock()?.execute("INSERT INTO annotations(id,book_hash,data) VALUES(?1,?2,?3) ON CONFLICT(id) DO UPDATE SET book_hash=excluded.book_hash,data=excluded.data",params![annotation.id,annotation.book_hash,json(&annotation)?])?;
        Ok(annotation)
    }
    pub fn delete_annotation(&self, id: &str) -> Result<(), AppError> { self.lock()?.execute("DELETE FROM annotations WHERE id=?1",[id])?; Ok(()) }
    pub fn list_kbs(&self) -> Result<Vec<KnowledgeBase>, AppError> {
        let conn = self.lock()?;
        let mut kbs: Vec<KnowledgeBase> = query_list(&conn,"SELECT data FROM knowledge_bases ORDER BY json_extract(data,'$.createdAt') DESC",[])?;
        for kb in &mut kbs { aggregate_kb(&conn,kb)?; } Ok(kbs)
    }
    pub fn get_kb(&self, id: &str) -> Result<Option<KnowledgeBase>, AppError> {
        let conn = self.lock()?;
        let mut kb: Option<KnowledgeBase> = query_one(&conn,"SELECT data FROM knowledge_bases WHERE id=?1",[id])?;
        if let Some(kb) = &mut kb { aggregate_kb(&conn,kb)?; } Ok(kb)
    }
    pub fn create_kb(&self, input: CreateKbInput) -> Result<KnowledgeBase, AppError> {
        let time = now();
        let kb = KnowledgeBase { id: new_id(), name: input.name, description: input.description,
            embedding_model_id: input.embedding_model_id, embedding_model_key: input.embedding_model_key,
            embedding_dim: input.embedding_dim, chunk_size: input.chunk_size, chunk_overlap: input.chunk_overlap,
            parent_chunk_size: input.parent_chunk_size, parent_mode: input.parent_mode,
            retrieval_config: input.retrieval_config.unwrap_or_default(), doc_count: 0,total_chunks: 0,total_tokens: 0,
            created_at: time, updated_at: time };
        self.lock()?.execute("INSERT INTO knowledge_bases(id,data) VALUES(?1,?2)",params![kb.id,json(&kb)?])?; Ok(kb)
    }
    pub fn update_kb(&self, id: &str, input: UpdateKbInput) -> Result<KnowledgeBase, AppError> {
        let mut conn = self.lock()?; let tx = conn.transaction()?;
        let mut kb: KnowledgeBase = query_one(&tx,"SELECT data FROM knowledge_bases WHERE id=?1",[id])?.ok_or_else(|| AppError::not_found("知识库"))?;
        let old_key = kb.embedding_model_key.clone();
        let old_dim = kb.embedding_dim;
        if let Some(v) = input.name { kb.name = v; }
        if let Some(v) = input.description { kb.description = v; }
        if let Some(v) = input.embedding_model_id { kb.embedding_model_id = v; }
        if let Some(v) = input.embedding_model_key { kb.embedding_model_key = v; }
        if let Some(v) = input.embedding_dim { kb.embedding_dim = v; }
        if let Some(v) = input.chunk_size { kb.chunk_size = v; }
        if let Some(v) = input.chunk_overlap { kb.chunk_overlap = v; }
        if let Some(v) = input.parent_chunk_size { kb.parent_chunk_size = v; }
        if let Some(v) = input.parent_mode { kb.parent_mode = v; }
        if let Some(v) = input.retrieval_config { kb.retrieval_config = v; }
        if old_key != kb.embedding_model_key || old_dim != kb.embedding_dim {
            tx.execute("DELETE FROM kb_chunk_embeddings WHERE chunk_id IN (SELECT id FROM kb_chunks WHERE kb_id=?1)",[id])?;
            let docs: Vec<KbDocument> = query_list(&tx,"SELECT data FROM kb_documents WHERE kb_id=?1",[id])?;
            for mut doc in docs { doc.status = KbDocStatus::Pending; doc.updated_at = now(); write_document(&tx,&doc)?; }
        }
        kb.updated_at = now();
        tx.execute("UPDATE knowledge_bases SET data=?2 WHERE id=?1",params![id,json(&kb)?])?;
        aggregate_kb(&tx,&mut kb)?; tx.commit()?; Ok(kb)
    }
    pub fn delete_kb(&self, id: &str) -> Result<(), AppError> {
        let mut conn = self.lock()?; let tx = conn.transaction()?;
        tx.execute("DELETE FROM kb_chunks_fts WHERE kb_id=?1",[id])?;
        let sessions: Vec<QaSession> = query_list(&tx,"SELECT data FROM qa_sessions WHERE kb_id=?1",[id])?;
        for mut session in sessions { session.kb_id = None; tx.execute("UPDATE qa_sessions SET data=?2 WHERE id=?1",params![session.id,json(&session)?])?; }
        tx.execute("DELETE FROM knowledge_bases WHERE id=?1",[id])?; tx.commit()?; Ok(())
    }
    pub fn list_kb_documents(&self, kb_id: &str) -> Result<Vec<KbDocument>, AppError> {
        query_list(&*self.lock()?,"SELECT data FROM kb_documents WHERE kb_id=?1 ORDER BY json_extract(data,'$.createdAt') DESC",[kb_id])
    }
    pub fn list_book_kbs(&self, book_hash: &str) -> Result<Vec<KbDocument>, AppError> {
        query_list(&*self.lock()?,"SELECT data FROM kb_documents WHERE book_hash=?1",[book_hash])
    }
    pub fn upsert_kb_doc_status(&self, input: UpsertKbDocStatusInput) -> Result<KbDocument, AppError> {
        let conn = self.lock()?;
        let existing: Option<KbDocument> = query_one(&conn,"SELECT data FROM kb_documents WHERE kb_id=?1 AND book_hash=?2",params![input.kb_id,input.book_hash])?;
        let mut doc = existing.unwrap_or_else(|| new_document(&input.kb_id,&input.book_hash,&input.book_title,&input.book_author,&input.book_format));
        doc.book_title = input.book_title; doc.book_author = input.book_author; doc.book_format = input.book_format;
        doc.status = input.status; doc.error = input.error; doc.updated_at = now();
        write_document(&conn,&doc)?; Ok(doc)
    }
    pub fn toggle_kb_document(&self, doc_id: &str, enabled: bool) -> Result<KbDocument, AppError> {
        let conn = self.lock()?;
        let mut doc: KbDocument = query_one(&conn,"SELECT data FROM kb_documents WHERE id=?1",[doc_id])?.ok_or_else(|| AppError::not_found("文档"))?;
        doc.enabled = enabled; doc.updated_at = now(); write_document(&conn,&doc)?; Ok(doc)
    }
    pub fn delete_kb_document(&self, doc_id: &str) -> Result<(), AppError> {
        let mut conn = self.lock()?; let tx = conn.transaction()?;
        tx.execute("DELETE FROM kb_chunks_fts WHERE doc_id=?1",[doc_id])?;
        tx.execute("DELETE FROM kb_documents WHERE id=?1",[doc_id])?; tx.commit()?; Ok(())
    }
    pub fn list_kb_segments(&self, doc_id: &str, search: Option<&str>, enabled_only: Option<bool>, page: Option<usize>, page_size: Option<usize>) -> Result<SegmentPage, AppError> {
        let conn = self.lock()?;
        let search = search.unwrap_or(""); let enabled = enabled_only.unwrap_or(false);
        let page_size = page_size.unwrap_or(20).max(1); let offset = page.unwrap_or(1).max(1).saturating_sub(1).saturating_mul(page_size);
        let filter = "doc_id=?1 AND (?2=0 OR enabled=1) AND (?3='' OR instr(lower(content),lower(?3))>0 OR instr(lower(chapter_title),lower(?3))>0)";
        let total = conn.query_row(&format!("SELECT count(*) FROM kb_segments WHERE {filter}"),params![doc_id,enabled,search],|r| r.get(0))?;
        let mut segments: Vec<KbSegment> = query_list(&conn,&format!("SELECT data FROM kb_segments WHERE {filter} ORDER BY position_index,id LIMIT ?4 OFFSET ?5"),params![doc_id,enabled,search,page_size as i64,offset as i64])?;
        for segment in &mut segments { attach_chunks(&conn,segment)?; }
        Ok(SegmentPage { segments,total })
    }
    pub fn toggle_kb_segment(&self, segment_id: &str, enabled: bool) -> Result<KbSegment, AppError> {
        let conn = self.lock()?;
        let mut segment = get_segment(&conn,segment_id)?; segment.enabled = enabled;
        conn.execute("UPDATE kb_segments SET enabled=?2,data=?3 WHERE id=?1",params![segment_id,enabled,json(&segment)?])?;
        attach_chunks(&conn,&mut segment)?; Ok(segment)
    }
    pub fn update_kb_segment_content(&self, segment_id: &str, content: String) -> Result<KbSegment, AppError> {
        let mut conn = self.lock()?; let tx = conn.transaction()?;
        let mut segment = get_segment(&tx,segment_id)?;
        let mut chunks: Vec<KbChunk> = query_list(&tx,"SELECT data FROM kb_chunks WHERE segment_id=?1 ORDER BY position_index,id",[segment_id])?;
        if chunks.len() != 1 {
            return Err(AppError::Message("只能编辑仅包含一个子分块的分段，请重新索引后再编辑".into()));
        }
        segment.token_count = estimate_tokens(&content); segment.content = content;
        tx.execute("UPDATE kb_segments SET content=?2,token_count=?3,data=?4 WHERE id=?1",params![segment_id,segment.content,segment.token_count as i64,json(&segment)?])?;
        let mut chunk = chunks.pop().ok_or_else(|| AppError::not_found("分块"))?;
        chunk.content = segment.content.clone(); chunk.token_count = segment.token_count;
        tx.execute("UPDATE kb_chunks SET content=?2,token_count=?3,data=?4 WHERE id=?1",params![chunk.id,chunk.content,chunk.token_count as i64,json(&chunk)?])?;
        tx.execute("DELETE FROM kb_chunks_fts WHERE chunk_id=?1",[&chunk.id])?;
        insert_fts(&tx,&chunk)?;
        tx.execute("DELETE FROM kb_chunk_embeddings WHERE chunk_id=?1",[&chunk.id])?;
        refresh_document_stats(&tx,&segment.doc_id)?;
        attach_chunks(&tx,&mut segment)?; tx.commit()?; Ok(segment)
    }
    pub fn delete_kb_segment(&self, segment_id: &str) -> Result<(), AppError> {
        let mut conn = self.lock()?; let tx = conn.transaction()?;
        let segment = get_segment(&tx,segment_id)?;
        tx.execute("DELETE FROM kb_chunks_fts WHERE chunk_id IN (SELECT id FROM kb_chunks WHERE segment_id=?1)",[segment_id])?;
        tx.execute("DELETE FROM kb_segments WHERE id=?1",[segment_id])?;
        refresh_document_stats(&tx,&segment.doc_id)?; tx.commit()?; Ok(())
    }
    pub fn commit_indexed_book(&self, input: CommitIndexedBookInput) -> Result<KbDocument, AppError> {
        let mut conn = self.lock()?; let tx = conn.transaction()?;
        let mut kb: KnowledgeBase = query_one(&tx,"SELECT data FROM knowledge_bases WHERE id=?1",[&input.kb_id])?.ok_or_else(|| AppError::not_found("知识库"))?;
        if input.model_key != kb.embedding_model_key || (kb.embedding_dim != 0 && input.embedding_dim != kb.embedding_dim) {
            return Err(AppError::Message("知识库嵌入模型已更改，请重新索引".into()));
        }
        if kb.embedding_dim == 0 && input.embedding_dim != 0 {
            kb.embedding_dim = input.embedding_dim;
            kb.updated_at = now();
            tx.execute("UPDATE knowledge_bases SET data=?2 WHERE id=?1",params![kb.id,json(&kb)?])?;
        }
        let old: Option<KbDocument> = query_one(&tx,"SELECT data FROM kb_documents WHERE kb_id=?1 AND book_hash=?2",params![input.kb_id,input.book_hash])?;
        let mut doc = old.unwrap_or_else(|| new_document(&input.kb_id,&input.book_hash,&input.book_title,&input.book_author,&input.book_format));
        tx.execute("DELETE FROM kb_chunks_fts WHERE doc_id=?1",[&doc.id])?;
        tx.execute("DELETE FROM kb_segments WHERE doc_id=?1",[&doc.id])?;
        doc.book_title = input.book_title; doc.book_author = input.book_author; doc.book_format = input.book_format;
        doc.segment_count = input.segments.len(); doc.chunk_count = input.chunks.len();
        doc.token_count = input.segments.iter().map(|s| s.token_count).sum();
        doc.status = if input.chunks.is_empty() { KbDocStatus::Empty } else { KbDocStatus::Indexed };
        doc.parsing_ms = Some(input.parsing_ms); doc.embedding_ms = Some(input.embedding_ms);
        doc.indexed_at = Some(now()); doc.updated_at = now(); doc.error = None;
        write_document(&tx,&doc)?;
        for item in input.segments {
            let segment = KbSegment { id: item.id, kb_id: doc.kb_id.clone(), doc_id: doc.id.clone(),book_hash: doc.book_hash.clone(),
                section_index: item.section_index,chapter_title: item.chapter_title,start_cfi: item.start_cfi,end_cfi: item.end_cfi,
                position_index: item.position_index,content: item.content,token_count: item.token_count,enabled: true,chunks: None };
            tx.execute("INSERT INTO kb_segments(id,kb_id,doc_id,book_hash,section_index,position_index,chapter_title,content,token_count,enabled,data) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,1,?10)",
                params![segment.id,segment.kb_id,segment.doc_id,segment.book_hash,segment.section_index,segment.position_index,segment.chapter_title,segment.content,segment.token_count as i64,json(&segment)?])?;
        }
        for item in input.chunks {
            let belongs: bool = tx.query_row("SELECT EXISTS(SELECT 1 FROM kb_segments WHERE id=?1 AND doc_id=?2)",params![item.segment_id,doc.id],|r| r.get(0))?;
            if !belongs { return Err(AppError::Message("子分块的父分段不属于当前文档".into())); }
            let chunk = KbChunk { id: item.id,segment_id: item.segment_id,kb_id: doc.kb_id.clone(),doc_id: doc.id.clone(),book_hash: doc.book_hash.clone(),
                section_index: item.section_index,chapter_title: item.chapter_title,start_cfi: item.start_cfi,end_cfi: item.end_cfi,
                position_index: item.position_index,content: item.content,token_count: item.token_count };
            tx.execute("INSERT INTO kb_chunks(id,segment_id,kb_id,doc_id,book_hash,section_index,position_index,content,token_count,data) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
                params![chunk.id,chunk.segment_id,chunk.kb_id,chunk.doc_id,chunk.book_hash,chunk.section_index,chunk.position_index,chunk.content,chunk.token_count as i64,json(&chunk)?])?;
            insert_fts(&tx,&chunk)?;
            if let Some(vector) = item.embedding {
                validate_vector(&vector,input.embedding_dim)?;
                tx.execute("INSERT INTO kb_chunk_embeddings(chunk_id,model_key,dim,vector) VALUES(?1,?2,?3,?4)",params![chunk.id,input.model_key,input.embedding_dim as i64,encode_vector(&vector)])?;
            }
        }
        tx.commit()?; Ok(doc)
    }
    pub fn lookup_embedding_cache(&self, model_key: &str, input_type: &str, text_hashes: &[String]) -> Result<Vec<CachedEmbeddingItem>, AppError> {
        let conn = self.lock()?;
        let mut statement = conn.prepare("SELECT dim,vector FROM embedding_cache WHERE model_key=?1 AND input_type=?2 AND text_hash=?3")?;
        let mut output = Vec::new();
        for hash in text_hashes {
            let value: Option<(usize,Vec<u8>)> = statement.query_row(params![model_key,input_type,hash],|r| Ok((r.get(0)?,r.get(1)?))).optional()?;
            if let Some((dim,bytes)) = value { let embedding = decode_vector(&bytes)?; validate_vector(&embedding,dim)?; output.push(CachedEmbeddingItem { text_hash: hash.clone(),embedding }); }
        }
        Ok(output)
    }
    pub fn store_embedding_cache(&self, model_key: &str, input_type: &str, dim: usize, items: &[StoreEmbeddingCacheItem]) -> Result<(), AppError> {
        let mut conn = self.lock()?; let tx = conn.transaction()?;
        for item in items {
            validate_vector(&item.embedding,dim)?;
            tx.execute("INSERT INTO embedding_cache(model_key,input_type,text_hash,dim,vector,created_at) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(model_key,input_type,text_hash) DO UPDATE SET dim=excluded.dim,vector=excluded.vector,created_at=excluded.created_at",
                params![model_key,input_type,item.text_hash,dim as i64,encode_vector(&item.embedding),now()])?;
        }
        tx.commit()?; Ok(())
    }
    pub fn record_hit_test(&self, input: RecordHitTestInput) -> Result<HitTestRecord, AppError> {
        let record = HitTestRecord { id: new_id(),kb_id: input.kb_id,query: input.query,search_method: input.search_method,
            result_count: input.result_count,top_score: input.top_score,degraded: input.degraded,latency_ms: input.latency_ms,created_at: now() };
        self.lock()?.execute("INSERT INTO hit_test_records(id,kb_id,created_at,data) VALUES(?1,?2,?3,?4)",params![record.id,record.kb_id,record.created_at,json(&record)?])?; Ok(record)
    }
    pub fn list_hit_tests(&self, kb_id: &str, limit: usize) -> Result<Vec<HitTestRecord>, AppError> {
        query_list(&*self.lock()?,"SELECT data FROM hit_test_records WHERE kb_id=?1 ORDER BY created_at DESC,rowid DESC LIMIT ?2",params![kb_id,limit as i64])
    }
    pub fn list_qa_sessions(&self, kb_id: Option<&str>, book_hash: Option<&str>) -> Result<Vec<QaSession>, AppError> {
        query_list(&*self.lock()?,"SELECT data FROM qa_sessions WHERE (?1 IS NULL OR kb_id=?1) AND (?2 IS NULL OR book_hash=?2) ORDER BY updated_at DESC,rowid DESC",params![kb_id,book_hash])
    }
    pub fn create_qa_session(&self, input: CreateQaSessionInput) -> Result<QaSession, AppError> {
        let session = QaSession { id: new_id(),kb_id: input.kb_id,book_hash: input.book_hash,title: input.title,
            spoiler_free: input.spoiler_free.unwrap_or(true),created_at: now(),updated_at: now() };
        self.lock()?.execute("INSERT INTO qa_sessions(id,kb_id,book_hash,updated_at,data) VALUES(?1,?2,?3,?4,?5)",params![session.id,session.kb_id,session.book_hash,session.updated_at,json(&session)?])?; Ok(session)
    }
    pub fn update_qa_session(&self, session_id: &str, title: Option<String>, spoiler_free: Option<bool>) -> Result<QaSession, AppError> {
        let conn = self.lock()?;
        let mut session: QaSession = query_one(&conn,"SELECT data FROM qa_sessions WHERE id=?1",[session_id])?.ok_or_else(|| AppError::not_found("会话"))?;
        if let Some(title) = title { session.title = title; }
        if let Some(spoiler_free) = spoiler_free { session.spoiler_free = spoiler_free; }
        session.updated_at = now();
        conn.execute("UPDATE qa_sessions SET updated_at=?2,data=?3 WHERE id=?1",params![session_id,session.updated_at,json(&session)?])?; Ok(session)
    }
    pub fn delete_qa_session(&self, session_id: &str) -> Result<(), AppError> { self.lock()?.execute("DELETE FROM qa_sessions WHERE id=?1",[session_id])?; Ok(()) }
    pub fn list_qa_messages(&self, session_id: &str) -> Result<Vec<QaMessage>, AppError> {
        query_list(&*self.lock()?,"SELECT data FROM qa_messages WHERE session_id=?1 ORDER BY created_at,rowid",[session_id])
    }
    pub fn append_qa_message(&self, input: AppendQaMessageInput) -> Result<QaMessage, AppError> {
        let mut conn = self.lock()?; let tx = conn.transaction()?;
        let mut session: QaSession = query_one(&tx,"SELECT data FROM qa_sessions WHERE id=?1",[&input.session_id])?.ok_or_else(|| AppError::not_found("会话"))?;
        let message = QaMessage { id: new_id(),session_id: input.session_id,role: input.role,content: input.content,
            citations: input.citations.unwrap_or_default(),model_name: input.model_name,degraded: input.degraded,created_at: now() };
        tx.execute("INSERT INTO qa_messages(id,session_id,created_at,data) VALUES(?1,?2,?3,?4)",params![message.id,message.session_id,message.created_at,json(&message)?])?;
        session.updated_at = message.created_at;
        tx.execute("UPDATE qa_sessions SET updated_at=?2,data=?3 WHERE id=?1",params![session.id,session.updated_at,json(&session)?])?;
        tx.commit()?; Ok(message)
    }
    pub fn storage_counts(&self) -> Result<(usize,usize), AppError> {
        let conn = self.lock()?;
        Ok((conn.query_row("SELECT count(*) FROM books",[],|r| r.get(0))?,conn.query_row("SELECT count(*) FROM embedding_cache",[],|r| r.get(0))?))
    }
}
fn aggregate_kb(conn: &Connection, kb: &mut KnowledgeBase) -> Result<(), AppError> {
    (kb.doc_count,kb.total_chunks,kb.total_tokens) = conn.query_row("SELECT count(*),coalesce(sum(chunk_count),0),coalesce(sum(token_count),0) FROM kb_documents WHERE kb_id=?1 AND status='indexed'",[&kb.id],|r| Ok((r.get(0)?,r.get(1)?,r.get(2)?)))?;
    Ok(())
}
fn new_document(kb_id: &str, book_hash: &str, title: &str, author: &str, format: &str) -> KbDocument {
    KbDocument { id: new_id(),kb_id: kb_id.into(),book_hash: book_hash.into(),book_title: title.into(),book_author: author.into(),
        book_format: format.into(),status: KbDocStatus::Pending,enabled: true,segment_count: 0,chunk_count: 0,token_count: 0,
        parsing_ms: None,embedding_ms: None,indexed_at: None,error: None,created_at: now(),updated_at: now() }
}
fn write_document(conn: &Connection, doc: &KbDocument) -> Result<(), AppError> {
    let status = serde_json::to_value(doc.status)?.as_str().unwrap_or("pending").to_owned();
    conn.execute("INSERT INTO kb_documents(id,kb_id,book_hash,enabled,status,segment_count,chunk_count,token_count,data) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9) ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled,status=excluded.status,segment_count=excluded.segment_count,chunk_count=excluded.chunk_count,token_count=excluded.token_count,data=excluded.data",
        params![doc.id,doc.kb_id,doc.book_hash,doc.enabled,status,doc.segment_count as i64,doc.chunk_count as i64,doc.token_count as i64,json(doc)?])?; Ok(())
}
fn get_segment(conn: &Connection, id: &str) -> Result<KbSegment, AppError> {
    query_one(conn,"SELECT data FROM kb_segments WHERE id=?1",[id])?.ok_or_else(|| AppError::not_found("分段"))
}
fn attach_chunks(conn: &Connection, segment: &mut KbSegment) -> Result<(), AppError> {
    segment.chunks = Some(query_list(conn,"SELECT data FROM kb_chunks WHERE segment_id=?1 ORDER BY position_index,id",[&segment.id])?); Ok(())
}
fn refresh_document_stats(conn: &Connection, id: &str) -> Result<(), AppError> {
    let mut doc: KbDocument = query_one(conn,"SELECT data FROM kb_documents WHERE id=?1",[id])?.ok_or_else(|| AppError::not_found("文档"))?;
    (doc.segment_count,doc.token_count) = conn.query_row("SELECT count(*),coalesce(sum(token_count),0) FROM kb_segments WHERE doc_id=?1",[id],|r| Ok((r.get(0)?,r.get(1)?)))?;
    doc.chunk_count = conn.query_row("SELECT count(*) FROM kb_chunks WHERE doc_id=?1",[id],|r| r.get(0))?;
    if doc.chunk_count == 0 && doc.status == KbDocStatus::Indexed { doc.status = KbDocStatus::Empty; }
    doc.updated_at = now(); write_document(conn,&doc)
}
fn insert_fts(conn: &Connection, chunk: &KbChunk) -> Result<(), AppError> {
    conn.execute("INSERT INTO kb_chunks_fts(chunk_id,kb_id,doc_id,search_text) VALUES(?1,?2,?3,?4)",params![chunk.id,chunk.kb_id,chunk.doc_id,tokenize_for_fts(&chunk.content)])?; Ok(())
}
pub fn is_cjk(ch: char) -> bool {
    matches!(ch as u32,0x3400..=0x4dbf | 0x4e00..=0x9fff | 0xf900..=0xfaff | 0x20000..=0x323af | 0x3040..=0x30ff | 0x31f0..=0x31ff | 0xac00..=0xd7af)
}
pub fn tokenize_for_fts(text: &str) -> String {
    let mut tokens = Vec::new(); let mut word = String::new(); let mut previous_cjk = None;
    for ch in text.chars() {
        if is_cjk(ch) {
            if !word.is_empty() { tokens.push(std::mem::take(&mut word)); }
            tokens.push(ch.to_string());
            if let Some(previous) = previous_cjk { tokens.push(format!("{previous}{ch}")); }
            previous_cjk = Some(ch);
        } else {
            previous_cjk = None;
            if ch.is_alphanumeric() { word.extend(ch.to_lowercase()); }
            else if !word.is_empty() { tokens.push(std::mem::take(&mut word)); }
        }
    }
    if !word.is_empty() { tokens.push(word); }
    tokens.join(" ")
}
pub fn fts_query(text: &str) -> String {
    let tokens = tokenize_for_fts(text);
    let mut seen = std::collections::HashSet::new();
    tokens.split_whitespace().filter(|token| seen.insert(*token)).take(24)
        .map(|token| format!("\"{}\"",token.replace('"',"\"\""))).collect::<Vec<_>>().join(" OR ")
}
pub fn encode_vector(vector: &[f32]) -> Vec<u8> { vector.iter().flat_map(|v| v.to_le_bytes()).collect() }
pub fn decode_vector(bytes: &[u8]) -> Result<Vec<f32>, AppError> {
    if bytes.len() % 4 != 0 { return Err(AppError::Message("向量字节长度无效".into())); }
    Ok(bytes.chunks_exact(4).map(|c| f32::from_le_bytes([c[0],c[1],c[2],c[3]])).collect())
}
fn validate_vector(vector: &[f32], dim: usize) -> Result<(), AppError> {
    if dim == 0 || vector.len() != dim || vector.iter().any(|v| !v.is_finite()) {
        return Err(AppError::Message("嵌入向量维度或数值无效".into()));
    }
    Ok(())
}
fn estimate_tokens(text: &str) -> usize {
    let cjk = text.chars().filter(|ch| is_cjk(*ch)).count();
    cjk + (text.chars().count() - cjk).div_ceil(4)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) fn fixture() -> (Database, KnowledgeBase) {
        let db = Database::from_connection(Connection::open_in_memory().unwrap()).unwrap();
        db.put_book(&Book {
            hash: "abcd".into(), title: "测试书".into(), author: "作者".into(), format: BookFormat::Epub,
            file_name: "book.epub".into(), file_size: 42, has_cover: false, cover_url: None,
            description: None, language: Some("zh-CN".into()), publisher: None, tags: vec![],
            status: ReadingStatus::Unread, progress: 0.0, last_location: None, last_chapter: None,
            added_at: 1, updated_at: 1, last_opened_at: None,
        }).unwrap();
        let kb = db.create_kb(CreateKbInput {
            name: "测试知识库".into(), description: String::new(), embedding_model_id: "embed".into(),
            embedding_model_key: "model-key".into(), embedding_dim: 2, chunk_size: 100,
            chunk_overlap: 10, parent_chunk_size: 200, parent_mode: ParentMode::Paragraph,
            retrieval_config: None,
        }).unwrap();
        (db,kb)
    }
    pub(crate) fn index_input(kb: &KnowledgeBase) -> CommitIndexedBookInput {
        CommitIndexedBookInput {
            kb_id: kb.id.clone(), book_hash: "abcd".into(), book_title: "测试书".into(), book_author: "作者".into(),
            book_format: "EPUB".into(), model_key: kb.embedding_model_key.clone(), embedding_dim: 2,
            parsing_ms: 2.5, embedding_ms: 3.5,
            segments: vec![CommitSegmentInput {
                id: "segment-1".into(), section_index: 0, chapter_title: "第一章".into(),
                start_cfi: "epubcfi(/6/2!/4/2)".into(), end_cfi: "epubcfi(/6/2!/4/4)".into(),
                position_index: 0, content: "中国知识库 Folio search".into(), token_count: 8,
            }],
            chunks: vec![CommitChunkInput {
                id: "chunk-1".into(), segment_id: "segment-1".into(), section_index: 0, chapter_title: "第一章".into(),
                start_cfi: "epubcfi(/6/2!/4/2)".into(), end_cfi: "epubcfi(/6/2!/4/4)".into(),
                position_index: 0, content: "中国知识库 Folio search".into(), token_count: 8, embedding: Some(vec![1.0,0.0]),
            }],
        }
    }
    #[test]
    fn cjk_fts_matches_characters_bigrams_long_queries_and_english() {
        assert_eq!(tokenize_for_fts("中国人 Folio-2026"),"中 国 中国 人 国人 folio 2026");
        let (db,kb) = fixture(); db.commit_indexed_book(index_input(&kb)).unwrap();
        let conn = db.lock().unwrap();
        for query in ["中","中国","中国知识库","FOLIO","\"中国\" OR (search):*"] {
            let count: usize = conn.query_row("SELECT count(*) FROM kb_chunks_fts WHERE kb_chunks_fts MATCH ?1",[fts_query(query)],|row| row.get(0)).unwrap();
            assert_eq!(count,1,"query {query}");
        }
    }
    #[test]
    fn indexed_commit_replaces_atomically_and_preserves_document_identity() {
        let (db,kb) = fixture();
        let first = db.commit_indexed_book(index_input(&kb)).unwrap();
        assert_eq!((first.segment_count,first.chunk_count,first.token_count),(1,1,8));
        assert_eq!(first.status,KbDocStatus::Indexed);
        let mut invalid = index_input(&kb); invalid.chunks[0].embedding = Some(vec![1.0]);
        assert!(db.commit_indexed_book(invalid).is_err());
        assert_eq!(db.list_kb_segments(&first.id,None,None,None,None).unwrap().segments[0].content,"中国知识库 Folio search");
        let mut replacement = index_input(&kb);
        replacement.segments[0].content = "新的内容".into(); replacement.chunks[0].content = "新的内容".into();
        let second = db.commit_indexed_book(replacement).unwrap(); assert_eq!(first.id,second.id);
        let conn = db.lock().unwrap();
        let rows: usize = conn.query_row("SELECT count(*) FROM kb_chunks_fts",[],|row| row.get(0)).unwrap(); assert_eq!(rows,1);
        let old_hits: usize = conn.query_row("SELECT count(*) FROM kb_chunks_fts WHERE kb_chunks_fts MATCH ?1",[fts_query("Folio")],|row| row.get(0)).unwrap(); assert_eq!(old_hits,0);
        drop(conn);
        let aggregate = db.get_kb(&kb.id).unwrap().unwrap(); assert_eq!((aggregate.doc_count,aggregate.total_chunks,aggregate.total_tokens),(1,1,8));
        let mut empty = index_input(&kb); empty.segments.clear(); empty.chunks.clear();
        assert_eq!(db.commit_indexed_book(empty).unwrap().status,KbDocStatus::Empty);
        assert_eq!(db.get_kb(&kb.id).unwrap().unwrap().doc_count,0);
    }
    #[test]
    fn cache_is_scoped_by_model_and_input_type_and_validates_dimensions() {
        let (db,_) = fixture();
        db.store_embedding_cache("model","document",2,&[StoreEmbeddingCacheItem { text_hash: "hash".into(),embedding: vec![0.25,-0.5] }]).unwrap();
        let hashes = ["hash".to_owned(),"missing".to_owned()];
        let values = db.lookup_embedding_cache("model","document",&hashes).unwrap();
        assert_eq!(values[0].embedding,vec![0.25,-0.5]); assert_eq!(values[0].text_hash,"hash");
        assert!(db.lookup_embedding_cache("model","query",&hashes).unwrap().is_empty());
        assert!(db.lookup_embedding_cache("other","document",&hashes).unwrap().is_empty());
        let items = [StoreEmbeddingCacheItem { text_hash: "hash".into(),embedding: vec![0.0] }];
        assert!(db.store_embedding_cache("model","document",2,&items).is_err());
        assert_eq!(decode_vector(&encode_vector(&[0.25,-0.5])).unwrap(),vec![0.25,-0.5]);
    }
    #[test]
    fn segment_deletion_cleans_fts_embeddings_and_document_totals() {
        let (db,kb) = fixture(); let document = db.commit_indexed_book(index_input(&kb)).unwrap();
        db.delete_kb_segment("segment-1").unwrap();
        let conn = db.lock().unwrap();
        for table in ["kb_chunks_fts","kb_chunks","kb_chunk_embeddings"] {
            let count: usize = conn.query_row(&format!("SELECT count(*) FROM {table}"),[],|row| row.get(0)).unwrap(); assert_eq!(count,0);
        }
        drop(conn);
        let doc = db.list_kb_documents(&kb.id).unwrap().pop().unwrap(); assert_eq!(doc.id,document.id);
        assert_eq!((doc.segment_count,doc.chunk_count,doc.token_count),(0,0,0)); assert_eq!(doc.status,KbDocStatus::Empty);
    }
    #[test]
    fn single_chunk_edits_replace_fts_and_invalidate_old_vectors() {
        let (db,kb) = fixture(); let document = db.commit_indexed_book(index_input(&kb)).unwrap();
        let segment = db.update_kb_segment_content("segment-1","更新后的文本".into()).unwrap();
        assert_eq!(segment.chunks.unwrap()[0].content,"更新后的文本");
        let conn = db.lock().unwrap();
        let vectors: usize = conn.query_row("SELECT count(*) FROM kb_chunk_embeddings",[],|row| row.get(0)).unwrap(); assert_eq!(vectors,0);
        let hits: usize = conn.query_row("SELECT count(*) FROM kb_chunks_fts WHERE kb_chunks_fts MATCH ?1",[fts_query("Folio")],|row| row.get(0)).unwrap(); assert_eq!(hits,0);
        drop(conn);
        let page = db.list_kb_segments(&document.id,Some("更新"),Some(true),Some(1),Some(20)).unwrap(); assert_eq!(page.total,1);
    }
}

#[cfg(test)]
mod cascade_tests {
    use super::*;
    use super::tests::{fixture,index_input};

    #[test]
    fn deleting_documents_knowledge_bases_and_books_removes_fts_rows() {
        for target in ["document","knowledge-base","book"] {
            let (db,kb) = fixture();
            let document = db.commit_indexed_book(index_input(&kb)).unwrap();
            match target {
                "document" => db.delete_kb_document(&document.id).unwrap(),
                "knowledge-base" => db.delete_kb(&kb.id).unwrap(),
                _ => db.delete_book("abcd").unwrap(),
            }
            let conn = db.lock().unwrap();
            let fts: usize = conn.query_row("SELECT count(*) FROM kb_chunks_fts",[],|row| row.get(0)).unwrap();
            let vectors: usize = conn.query_row("SELECT count(*) FROM kb_chunk_embeddings",[],|row| row.get(0)).unwrap();
            assert_eq!((fts,vectors),(0,0),"{target}");
        }
    }
    #[test]
    fn initial_unknown_embedding_dimension_is_inferred_from_committed_vectors() {
        let (db,kb) = fixture();
        let mut unknown = kb.clone(); unknown.embedding_dim = 0;
        db.lock().unwrap().execute("UPDATE knowledge_bases SET data=?2 WHERE id=?1",params![kb.id,json(&unknown).unwrap()]).unwrap();
        db.commit_indexed_book(index_input(&kb)).unwrap();
        assert_eq!(db.get_kb(&kb.id).unwrap().unwrap().embedding_dim,2);
    }
}
