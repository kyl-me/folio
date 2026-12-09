use serde::{Deserialize, Serialize};
use std::collections::HashMap;

macro_rules! string_enum {
    ($name:ident { $($variant:ident => $value:literal),+ $(,)? }) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
        pub enum $name { $(#[serde(rename = $value)] $variant),+ }
    };
}
macro_rules! model {
    ($name:ident { $($field:ident : $ty:ty),* $(,)? }) => {
        #[derive(Debug, Clone, Serialize, Deserialize)]
        #[serde(rename_all = "camelCase")]
        pub struct $name { $(pub $field: $ty),* }
    };
}
string_enum!(BookFormat { Epub => "EPUB", Pdf => "PDF", Mobi => "MOBI", Azw3 => "AZW3", Azw => "AZW", Fb2 => "FB2", Cbz => "CBZ", Txt => "TXT", Html => "HTML", Md => "MD" });
string_enum!(ReadingStatus { Unread => "unread", Reading => "reading", Finished => "finished" });
string_enum!(AnnotationType { Highlight => "highlight", Underline => "underline", Squiggly => "squiggly", Bookmark => "bookmark" });
string_enum!(AnnotationColor { Yellow => "yellow", Green => "green", Blue => "blue", Pink => "pink", Purple => "purple" });
string_enum!(ReaderThemeId { Light => "light", Sepia => "sepia", Grass => "grass", Gray => "gray", Dark => "dark", Midnight => "midnight" });
string_enum!(FlowMode { Paginated => "paginated", Scrolled => "scrolled" });
string_enum!(FontFamilyId { System => "system", Serif => "serif", Sans => "sans", Kai => "kai", Mono => "mono" });
string_enum!(UiTheme { Light => "light", Dark => "dark" });
string_enum!(ProviderType { OpenaiCompatible => "openai-compatible", Ollama => "ollama" });
string_enum!(ModelRole { Llm => "llm", Embedding => "embedding", Rerank => "rerank" });
string_enum!(ParentMode { Paragraph => "paragraph", FullDoc => "full_doc", None => "none" });
string_enum!(SearchMethod { Hybrid => "hybrid", Semantic => "semantic", FullText => "full_text" });
string_enum!(RerankMode { RerankModel => "rerank_model", WeightedScore => "weighted_score", Rrf => "rrf" });
string_enum!(KbDocStatus { Pending => "pending", Indexing => "indexing", Indexed => "indexed", Failed => "failed", Empty => "empty" });
string_enum!(QaRole { User => "user", Assistant => "assistant" });
string_enum!(HttpMethod { Get => "GET", Post => "POST", Put => "PUT", Delete => "DELETE" });
string_enum!(IndexingStage { Parsing => "parsing", Chunking => "chunking", Embedding => "embedding", Writing => "writing", Done => "done", Failed => "failed", Cancelled => "cancelled" });
model!(Book {
    hash: String, title: String, author: String, format: BookFormat, file_name: String,
    file_size: u64, has_cover: bool, cover_url: Option<String>, description: Option<String>,
    language: Option<String>, publisher: Option<String>, tags: Vec<String>, status: ReadingStatus,
    progress: f64, last_location: Option<String>, last_chapter: Option<String>, added_at: i64,
    updated_at: i64, last_opened_at: Option<i64>
});
model!(BookMetadataPatch {
    title: Option<String>, author: Option<String>, description: Option<String>, language: Option<String>,
    publisher: Option<String>, tags: Option<Vec<String>>, status: Option<ReadingStatus>
});
model!(ReadingProgress {
    book_hash: String, cfi: String, fraction: f64, section_index: i64, chapter_title: Option<String>,
    position_index: Option<i64>, page: Option<i64>, total_pages: Option<i64>, updated_at: i64
});
model!(BookAnnotation {
    id: String, book_hash: String, r#type: AnnotationType, cfi: String, text: String, note: String,
    color: AnnotationColor, chapter_title: Option<String>, section_index: Option<i64>, created_at: i64, updated_at: i64
});
model!(ImportBookResult { book: Book, duplicate: bool });
model!(ScannedBookFile { path: String, file_name: String, format: BookFormat, file_size: u64 });
model!(ReaderSettings {
    theme: ReaderThemeId, font_size: f64, line_height: f64, font_family: FontFamilyId,
    margin_x: f64, margin_y: f64, max_inline_size: f64, flow: FlowMode, columns: u8,
    paragraph_spacing: f64, justify: bool
});
model!(TocItem { id: String, label: String, href: String, subitems: Option<Vec<TocItem>> });
model!(BookSearchMatch { cfi: String, excerpt: String, chapter_title: Option<String> });
model!(SelectionRect { left: f64, top: f64, right: f64, bottom: f64 });
model!(ActiveSelection { cfi: String, text: String, rect: SelectionRect, section_index: Option<i64>, chapter_title: Option<String> });
model!(CitationJumpTarget { book_hash: String, cfi: String, end_cfi: Option<String>, quote: Option<String>, chapter_title: Option<String>, nonce: u64 });
model!(ModelProvider { id: String, name: String, r#type: ProviderType, base_url: String, api_key: String, enabled: bool });
model!(ModelEntry {
    id: String, provider_id: String, role: ModelRole, model_name: String, display_name: String,
    embedding_dim: Option<usize>, max_batch_size: Option<usize>, query_prefix: Option<String>,
    document_prefix: Option<String>, context_window: Option<usize>, temperature: Option<f64>
});
model!(AppSettings {
    ui_theme: UiTheme, providers: Vec<ModelProvider>, models: Vec<ModelEntry>,
    default_llm_model_id: Option<String>, default_embedding_model_id: Option<String>,
    default_rerank_model_id: Option<String>, reader: ReaderSettings
});
model!(HttpProxyRequest { request_id: Option<String>, method: HttpMethod, url: String, headers: HashMap<String, String>, body: Option<String>, timeout_secs: Option<u64> });
model!(HttpProxyResponse { status: u16, headers: HashMap<String, String>, body: String });
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum HttpStreamEvent {
    Headers { status: u16 }, Chunk { data: String }, Done, Error { message: String },
}
model!(RetrievalConfig {
    search_method: SearchMethod, top_k: usize, score_threshold_enabled: bool, score_threshold: f64,
    rerank_enabled: bool, rerank_mode: RerankMode, rerank_model_id: Option<String>, vector_weight: f64, keyword_weight: f64
});
model!(KnowledgeBase {
    id: String, name: String, description: String, embedding_model_id: String, embedding_model_key: String,
    embedding_dim: usize, chunk_size: usize, chunk_overlap: usize, parent_chunk_size: usize,
    parent_mode: ParentMode, retrieval_config: RetrievalConfig, doc_count: usize, total_chunks: usize,
    total_tokens: usize, created_at: i64, updated_at: i64
});
model!(CreateKbInput {
    name: String, description: String, embedding_model_id: String, embedding_model_key: String,
    embedding_dim: usize, chunk_size: usize, chunk_overlap: usize, parent_chunk_size: usize,
    parent_mode: ParentMode, retrieval_config: Option<RetrievalConfig>
});
model!(UpdateKbInput {
    name: Option<String>, description: Option<String>, embedding_model_id: Option<String>, embedding_model_key: Option<String>,
    embedding_dim: Option<usize>, chunk_size: Option<usize>, chunk_overlap: Option<usize>, parent_chunk_size: Option<usize>,
    parent_mode: Option<ParentMode>, retrieval_config: Option<RetrievalConfig>
});
model!(KbDocument {
    id: String, kb_id: String, book_hash: String, book_title: String, book_author: String, book_format: String,
    status: KbDocStatus, enabled: bool, segment_count: usize, chunk_count: usize, token_count: usize,
    parsing_ms: Option<f64>, embedding_ms: Option<f64>, indexed_at: Option<i64>, error: Option<String>, created_at: i64, updated_at: i64
});
model!(UpsertKbDocStatusInput {
    kb_id: String, book_hash: String, book_title: String, book_author: String, book_format: String,
    status: KbDocStatus, error: Option<String>
});
model!(KbSegment {
    id: String, kb_id: String, doc_id: String, book_hash: String, section_index: i64,
    chapter_title: String, start_cfi: String, end_cfi: String, position_index: i64, content: String,
    token_count: usize, enabled: bool, chunks: Option<Vec<KbChunk>>
});
model!(KbChunk {
    id: String, segment_id: String, kb_id: String, doc_id: String, book_hash: String, section_index: i64,
    chapter_title: String, start_cfi: String, end_cfi: String, position_index: i64, content: String, token_count: usize
});
model!(SegmentPage { segments: Vec<KbSegment>, total: usize });
model!(CommitSegmentInput {
    id: String, section_index: i64, chapter_title: String, start_cfi: String, end_cfi: String,
    position_index: i64, content: String, token_count: usize
});
model!(CommitChunkInput {
    id: String, segment_id: String, section_index: i64, chapter_title: String, start_cfi: String, end_cfi: String,
    position_index: i64, content: String, token_count: usize, embedding: Option<Vec<f32>>
});
model!(CommitIndexedBookInput {
    kb_id: String, book_hash: String, book_title: String, book_author: String, book_format: String,
    model_key: String, embedding_dim: usize, parsing_ms: f64, embedding_ms: f64,
    segments: Vec<CommitSegmentInput>, chunks: Vec<CommitChunkInput>
});
model!(CachedEmbeddingItem { text_hash: String, embedding: Vec<f32> });
model!(StoreEmbeddingCacheItem { text_hash: String, embedding: Vec<f32> });
model!(HybridSearchInput {
    kb_id: String, query: String, query_embedding: Option<Vec<f32>>, model_key: Option<String>,
    book_hash: Option<String>, max_position_index: Option<i64>, max_section_index: Option<i64>,
    search_method: SearchMethod, top_k: usize, candidate_multiplier: Option<usize>, rerank_mode: RerankMode,
    vector_weight: f64, keyword_weight: f64, score_threshold_enabled: bool, score_threshold: f64, apply_final_threshold: bool
});
model!(RetrievalHit {
    chunk_id: String, segment_id: String, doc_id: String, kb_id: String, book_hash: String, book_title: String,
    chapter_title: String, section_index: i64, start_cfi: String, end_cfi: String, position_index: i64,
    chunk_content: String, segment_content: String, score: f64, vector_score: Option<f64>, keyword_score: Option<f64>, rerank_score: Option<f64>
});
model!(HybridSearchOutput { hits: Vec<RetrievalHit>, candidate_count: usize, latency_ms: f64 });
model!(HitTestRecord {
    id: String, kb_id: String, query: String, search_method: SearchMethod, result_count: usize,
    top_score: Option<f64>, degraded: bool, latency_ms: f64, created_at: i64
});
model!(RecordHitTestInput {
    kb_id: String, query: String, search_method: SearchMethod, result_count: usize,
    top_score: Option<f64>, degraded: bool, latency_ms: f64
});
model!(IndexingProgress {
    kb_id: String, book_hash: String, stage: IndexingStage, current_section: usize, total_sections: usize,
    embedded_chunks: usize, total_chunks: usize, cached_chunks: usize, message: String
});
model!(QaCitation {
    index: usize, chunk_id: String, segment_id: String, book_hash: String, book_title: String,
    chapter_title: String, start_cfi: String, end_cfi: String, excerpt: String, score: f64
});
model!(QaSession { id: String, kb_id: Option<String>, book_hash: Option<String>, title: String, spoiler_free: bool, created_at: i64, updated_at: i64 });
model!(CreateQaSessionInput { kb_id: Option<String>, book_hash: Option<String>, title: String, spoiler_free: Option<bool> });
model!(QaMessage { id: String, session_id: String, role: QaRole, content: String, citations: Vec<QaCitation>, model_name: Option<String>, degraded: Option<bool>, created_at: i64 });
model!(AppendQaMessageInput { session_id: String, role: QaRole, content: String, citations: Option<Vec<QaCitation>>, model_name: Option<String>, degraded: Option<bool> });
model!(StorageStats { data_dir: String, books_count: usize, books_bytes: u64, db_bytes: u64, embedding_cache_entries: usize });

impl Default for ReaderSettings {
    fn default() -> Self {
        Self { theme: ReaderThemeId::Sepia, font_size: 18.0, line_height: 1.75,
            font_family: FontFamilyId::Serif, margin_x: 56.0, margin_y: 40.0, max_inline_size: 780.0,
            flow: FlowMode::Paginated, columns: 2, paragraph_spacing: 0.75, justify: true }
    }
}
impl Default for AppSettings {
    fn default() -> Self {
        Self { ui_theme: UiTheme::Light, providers: vec![ModelProvider {
            id: "ollama-local".into(), name: "Ollama (本地)".into(), r#type: ProviderType::Ollama,
            base_url: "http://127.0.0.1:11434".into(), api_key: String::new(), enabled: true,
        }], models: vec![], default_llm_model_id: None, default_embedding_model_id: None,
            default_rerank_model_id: None, reader: ReaderSettings::default() }
    }
}
impl Default for RetrievalConfig {
    fn default() -> Self {
        Self { search_method: SearchMethod::Hybrid, top_k: 6, score_threshold_enabled: false,
            score_threshold: 0.35, rerank_enabled: false, rerank_mode: RerankMode::Rrf,
            rerank_model_id: None, vector_weight: 0.7, keyword_weight: 0.3 }
    }
}
