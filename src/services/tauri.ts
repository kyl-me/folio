import { Channel, invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import type {
  AppendQaMessageInput,
  AppSettings,
  Book,
  BookAnnotation,
  BookMetadataPatch,
  CachedEmbeddingItem,
  CommitIndexedBookInput,
  CreateKbInput,
  CreateQaSessionInput,
  HitTestRecord,
  HttpProxyRequest,
  HttpProxyResponse,
  HttpStreamEvent,
  HybridSearchInput,
  HybridSearchOutput,
  ImportBookResult,
  KbDocument,
  KbSegment,
  KnowledgeBase,
  QaMessage,
  QaSession,
  ReadingProgress,
  RecordHitTestInput,
  ScannedBookFile,
  SegmentPage,
  StorageStats,
  StoreEmbeddingCacheItem,
  UpdateKbInput,
  UpsertKbDocStatusInput,
} from '@/types';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function formatError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

// --- System & Settings ---

export function getStorageStats(): Promise<StorageStats> {
  return invoke<StorageStats>('get_storage_stats');
}

export function getSettings(): Promise<AppSettings> {
  return invoke<AppSettings>('get_settings');
}

export function saveSettings(settings: AppSettings): Promise<AppSettings> {
  return invoke<AppSettings>('save_settings', { settings });
}

// --- Dialog helpers ---

export const BOOK_EXTENSIONS = ['epub', 'pdf', 'mobi', 'azw3', 'azw', 'fb2', 'cbz', 'txt', 'md', 'markdown', 'html', 'htm', 'xhtml'];

export async function pickBookFiles(): Promise<string[]> {
  const selected = await open({
    multiple: true,
    title: '选择要导入的电子书',
    filters: [
      {
        name: '电子书文件',
        extensions: BOOK_EXTENSIONS,
      },
    ],
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function pickBookDirectory(): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false,
    title: '选择包含电子书的文件夹',
  });
  if (!selected || Array.isArray(selected)) return null;
  return selected;
}

export async function pickSaveMarkdownPath(defaultName: string): Promise<string | null> {
  const selected = await save({
    title: '导出笔记为 Markdown',
    defaultPath: defaultName.endsWith('.md') ? defaultName : `${defaultName}.md`,
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  });
  return selected ?? null;
}

export function exportTextFile(path: string, content: string): Promise<void> {
  return invoke<void>('export_text_file', { path, content });
}

// --- Library & Books ---

export function listBooks(): Promise<Book[]> {
  return invoke<Book[]>('list_books');
}

export function getBook(hash: string): Promise<Book | null> {
  return invoke<Book | null>('get_book', { hash });
}

export function importBook(sourcePath: string): Promise<ImportBookResult> {
  return invoke<ImportBookResult>('import_book', { sourcePath });
}

export function importBooks(sourcePaths: string[]): Promise<ImportBookResult[]> {
  return invoke<ImportBookResult[]>('import_books', { sourcePaths });
}

export function scanDirectoryForBooks(dirPath: string): Promise<ScannedBookFile[]> {
  return invoke<ScannedBookFile[]>('scan_directory_for_books', { dirPath });
}

export function updateBookMetadata(hash: string, patch: BookMetadataPatch): Promise<Book> {
  return invoke<Book>('update_book_metadata', { hash, patch });
}

export function saveBookCover(hash: string, imageBase64: string): Promise<Book> {
  return invoke<Book>('save_book_cover', { hash, imageBase64 });
}

export function deleteBook(hash: string): Promise<void> {
  return invoke<void>('delete_book', { hash });
}

export async function readBookBytes(hash: string): Promise<Uint8Array<ArrayBuffer>> {
  const raw = await invoke<ArrayBuffer | number[]>('read_book_bytes', { hash });
  if (raw instanceof ArrayBuffer) {
    return new Uint8Array(raw);
  }
  return new Uint8Array(raw);
}

export function readCoverDataUrl(hash: string): Promise<string | null> {
  return invoke<string | null>('read_cover_data_url', { hash });
}

export function markBookOpened(hash: string): Promise<Book> {
  return invoke<Book>('mark_book_opened', { hash });
}

// --- Reading Progress & Annotations ---

export function getReadingProgress(bookHash: string): Promise<ReadingProgress | null> {
  return invoke<ReadingProgress | null>('get_reading_progress', { bookHash });
}

export function saveReadingProgress(progress: ReadingProgress): Promise<void> {
  return invoke<void>('save_reading_progress', { progress });
}

export function listAnnotations(bookHash: string): Promise<BookAnnotation[]> {
  return invoke<BookAnnotation[]>('list_annotations', { bookHash });
}

export function upsertAnnotation(annotation: BookAnnotation): Promise<BookAnnotation> {
  return invoke<BookAnnotation>('upsert_annotation', { annotation });
}

export function deleteAnnotation(id: string): Promise<void> {
  return invoke<void>('delete_annotation', { id });
}

// --- Knowledge Bases & Documents ---

export function listKbs(): Promise<KnowledgeBase[]> {
  return invoke<KnowledgeBase[]>('list_kbs');
}

export function getKb(id: string): Promise<KnowledgeBase | null> {
  return invoke<KnowledgeBase | null>('get_kb', { id });
}

export function createKb(input: CreateKbInput): Promise<KnowledgeBase> {
  return invoke<KnowledgeBase>('create_kb', { input });
}

export function updateKb(id: string, input: UpdateKbInput): Promise<KnowledgeBase> {
  return invoke<KnowledgeBase>('update_kb', { id, input });
}

export function deleteKb(id: string): Promise<void> {
  return invoke<void>('delete_kb', { id });
}

export function listKbDocuments(kbId: string): Promise<KbDocument[]> {
  return invoke<KbDocument[]>('list_kb_documents', { kbId });
}

export function listBookKbs(bookHash: string): Promise<KbDocument[]> {
  return invoke<KbDocument[]>('list_book_kbs', { bookHash });
}

export function upsertKbDocStatus(input: UpsertKbDocStatusInput): Promise<KbDocument> {
  return invoke<KbDocument>('upsert_kb_doc_status', { input });
}

export function toggleKbDocument(docId: string, enabled: boolean): Promise<KbDocument> {
  return invoke<KbDocument>('toggle_kb_document', { docId, enabled });
}

export function deleteKbDocument(docId: string): Promise<void> {
  return invoke<void>('delete_kb_document', { docId });
}

export function listKbSegments(params: {
  docId: string;
  search?: string;
  enabledOnly?: boolean;
  page?: number;
  pageSize?: number;
}): Promise<SegmentPage> {
  return invoke<SegmentPage>('list_kb_segments', params);
}

export function toggleKbSegment(segmentId: string, enabled: boolean): Promise<KbSegment> {
  return invoke<KbSegment>('toggle_kb_segment', { segmentId, enabled });
}

export function updateKbSegmentContent(segmentId: string, content: string): Promise<KbSegment> {
  return invoke<KbSegment>('update_kb_segment_content', { segmentId, content });
}

export function deleteKbSegment(segmentId: string): Promise<void> {
  return invoke<void>('delete_kb_segment', { segmentId });
}

export function commitIndexedBook(input: CommitIndexedBookInput): Promise<KbDocument> {
  return invoke<KbDocument>('commit_indexed_book', { input });
}

export function lookupEmbeddingCache(
  modelKey: string,
  inputType: string,
  textHashes: string[],
): Promise<CachedEmbeddingItem[]> {
  return invoke<CachedEmbeddingItem[]>('lookup_embedding_cache', {
    modelKey,
    inputType,
    textHashes,
  });
}

export function storeEmbeddingCache(
  modelKey: string,
  inputType: string,
  dim: number,
  items: StoreEmbeddingCacheItem[],
): Promise<void> {
  return invoke<void>('store_embedding_cache', {
    modelKey,
    inputType,
    dim,
    items,
  });
}

// --- Retrieval & Hit Testing ---

export function sectionChunkBounds(kbId: string, bookHash: string, sectionIndex: number) {
  return invoke<[number, string, string][]>('section_chunk_bounds', { kbId, bookHash, sectionIndex });
}

export function hybridSearch(input: HybridSearchInput): Promise<HybridSearchOutput> {
  return invoke<HybridSearchOutput>('hybrid_search', { input });
}

export function recordHitTest(input: RecordHitTestInput): Promise<HitTestRecord> {
  return invoke<HitTestRecord>('record_hit_test', { input });
}

export function listHitTests(kbId: string, limit = 30): Promise<HitTestRecord[]> {
  return invoke<HitTestRecord[]>('list_hit_tests', { kbId, limit });
}

// --- QA Sessions & Messages ---

export function listQaSessions(params?: {
  kbId?: string;
  bookHash?: string;
}): Promise<QaSession[]> {
  return invoke<QaSession[]>('list_qa_sessions', {
    kbId: params?.kbId ?? null,
    bookHash: params?.bookHash ?? null,
  });
}

export function createQaSession(input: CreateQaSessionInput): Promise<QaSession> {
  return invoke<QaSession>('create_qa_session', { input });
}

export function renameQaSession(sessionId: string, title: string): Promise<QaSession> {
  return invoke<QaSession>('rename_qa_session', { sessionId, title });
}

export function updateQaSessionSpoiler(sessionId: string, spoilerFree: boolean): Promise<QaSession> {
  return invoke<QaSession>('update_qa_session_spoiler', { sessionId, spoilerFree });
}

export function deleteQaSession(sessionId: string): Promise<void> {
  return invoke<void>('delete_qa_session', { sessionId });
}

export function listQaMessages(sessionId: string): Promise<QaMessage[]> {
  return invoke<QaMessage[]>('list_qa_messages', { sessionId });
}

export function appendQaMessage(input: AppendQaMessageInput): Promise<QaMessage> {
  return invoke<QaMessage>('append_qa_message', { input });
}

// --- HTTP Proxy (CORS-free Model API calls) ---

export function httpProxyRequest(request: HttpProxyRequest): Promise<HttpProxyResponse> {
  return invoke<HttpProxyResponse>('http_proxy_request', { request });
}

export function httpProxyStream(
  request: HttpProxyRequest,
  onMessage: (event: HttpStreamEvent) => void,
): Promise<void> {
  const onEvent = new Channel<HttpStreamEvent>();
  onEvent.onmessage = onMessage;
  return invoke<void>('http_proxy_stream', { request, onEvent });
}

export function httpProxyCancel(requestId: string): Promise<void> {
  return invoke<void>('http_proxy_cancel', { requestId });
}
