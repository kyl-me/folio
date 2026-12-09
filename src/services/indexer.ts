import type { FoliateBook } from '@foliate-js/view.js';
import type { Book, CommitChunkInput, CommitSegmentInput, IndexingProgress, KbDocument, KnowledgeBase, StoreEmbeddingCacheItem } from '@/types';
import { chunkPlainTextSection, chunkSectionDom, type ChunkingParams } from '@/services/chunker';
import { decodeTextBuffer, openFoliateBook } from '@/services/bookLoader';
import { buildEmbeddingModelKey, embedTexts } from '@/services/modelClient';
import * as api from '@/services/tauri';
import { useSettingsStore } from '@/stores/settingsStore';
import { useKnowledgeStore } from '@/stores/knowledgeStore';
import { useAppStore } from '@/stores/appStore';

export interface IndexBookOptions { kb: KnowledgeBase; book: Book; onProgress?: (progress: IndexingProgress) => void; signal?: AbortSignal; }

async function hashText(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
  }
  let hash = 2166136261;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function titleMap(book: FoliateBook): Map<number, string> {
  const result = new Map<number, string>();
  const walk = (items: NonNullable<FoliateBook['toc']>): void => {
    for (const item of items) {
      const resolved = item.href ? book.resolveHref?.(item.href) : null;
      if (resolved && item.label) result.set(resolved.index, item.label);
      if (item.subitems) walk(item.subitems);
    }
  };
  walk(book.toc ?? []);
  return result;
}

export async function indexBookIntoKb(options: IndexBookOptions): Promise<KbDocument> {
  const { kb, book, signal, onProgress } = options;
  const progress = (stage: IndexingProgress['stage'], currentSection: number, totalSections: number, embeddedChunks: number, totalChunks: number, cachedChunks: number, message: string): void => onProgress?.({ kbId: kb.id, bookHash: book.hash, stage, currentSection, totalSections, embeddedChunks, totalChunks, cachedChunks, message });
  let foliate: FoliateBook | null = null;
  const started = Date.now();
  let embeddingMs = 0;
  try {
    await api.upsertKbDocStatus({ kbId: kb.id, bookHash: book.hash, bookTitle: book.title, bookAuthor: book.author, bookFormat: book.format, status: 'indexing' });
    const bytes = await api.readBookBytes(book.hash);
    foliate = await openFoliateBook(new File([bytes], book.fileName, { type: 'application/octet-stream' }), book.format);
    const sections = foliate.sections ?? [];
    const titles = titleMap(foliate);
    const chunkOptions: ChunkingParams = { chunkSize: kb.chunkSize, chunkOverlap: kb.chunkOverlap, parentChunkSize: kb.parentChunkSize, parentMode: kb.parentMode };
    const segments: CommitSegmentInput[] = []; const chunks: CommitChunkInput[] = [];
    let position = 0;
    for (let index = 0; index < sections.length; index++) {
      if (signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
      progress('parsing', index + 1, sections.length, 0, chunks.length, 0, `正在解析 ${index + 1}/${sections.length}`);
      const section = sections[index]!;
      try {
        const doc = await section.createDocument?.();
        const chapterTitle = titles.get(index) ?? section.href ?? `第 ${index + 1} 节`;
        let plainText = '';
        if (!doc) {
          const loaded = await section.load?.();
          if (loaded) {
            const rawHtml = loaded.startsWith('blob:') ? await fetch(loaded).then((res) => res.text()) : loaded;
            const parsed = new DOMParser().parseFromString(rawHtml, 'text/html');
            plainText = parsed.body.textContent ?? '';
          } else if (sections.length <= 1) {
            plainText = decodeTextBuffer(bytes);
          }
        }
        const result = doc
          ? chunkSectionDom({ doc, sectionIndex: index, chapterTitle, bookHash: book.hash, startPositionIndex: position, options: chunkOptions })
          : chunkPlainTextSection({ text: plainText, sectionIndex: index, chapterTitle, bookHash: book.hash, startPositionIndex: position, options: chunkOptions });
        segments.push(...result.segments.map((segment) => ({ ...segment, id: `${kb.id}-${segment.id}` })));
        chunks.push(...result.chunks.map((chunk) => ({ ...chunk, id: `${kb.id}-${chunk.id}`, segmentId: `${kb.id}-${chunk.segmentId}` }))); position = result.nextPositionIndex;
      } finally { section.unload?.(); }
      progress('chunking', index + 1, sections.length, 0, chunks.length, 0, `已切分 ${chunks.length} 个片段`);
    }
    if (signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
    const resolved = useSettingsStore.getState().resolveModel(kb.embeddingModelId);
    if (kb.embeddingModelId && !resolved) throw new Error('知识库 Embedding 模型不可用');
    let embeddingDim = kb.embeddingDim;
    let embeddedChunks = 0; let cachedChunks = 0;
    if (resolved && chunks.length) {
      const { model, provider } = resolved;
      const modelKey = buildEmbeddingModelKey(provider, model);
      const hashes = await Promise.all(chunks.map((chunk) => hashText(`${model.documentPrefix ?? ''}${chunk.content}`)));
      const cached = new Map<string, number[]>();
      for (let offset = 0; offset < hashes.length; offset += 200) {
        const entries = await api.lookupEmbeddingCache(modelKey, 'document', hashes.slice(offset, offset + 200));
        for (const entry of entries) cached.set(entry.textHash, entry.embedding);
      }
      const uncached: Array<{ chunk: CommitChunkInput; hash: string }> = [];
      chunks.forEach((chunk, index) => { const vector = cached.get(hashes[index]!); if (vector) { chunk.embedding = vector; embeddingDim = vector.length; cachedChunks++; } else uncached.push({ chunk, hash: hashes[index]! }); });
      const batchSize = Math.max(1, model.maxBatchSize ?? 16);
      const embedStarted = Date.now();
      for (let offset = 0; offset < uncached.length; offset += batchSize) {
        if (signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
        const batch = uncached.slice(offset, offset + batchSize);
        const vectors = await embedTexts(provider, model, batch.map((item) => item.chunk.content), 'document', signal);
        embeddingDim = vectors[0]?.length ?? embeddingDim;
        const cacheItems: StoreEmbeddingCacheItem[] = [];
        batch.forEach((item, index) => { const vector = vectors[index]!; item.chunk.embedding = vector; cacheItems.push({ textHash: item.hash, embedding: vector }); });
        await api.storeEmbeddingCache(modelKey, 'document', embeddingDim, cacheItems);
        embeddedChunks += batch.length;
        progress('embedding', sections.length, sections.length, embeddedChunks, chunks.length, cachedChunks, `已向量化 ${embeddedChunks + cachedChunks}/${chunks.length}`);
      }
      embeddingMs = Date.now() - embedStarted;
    }
    if (signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
    progress('writing', sections.length, sections.length, embeddedChunks, chunks.length, cachedChunks, '正在写入索引');
    const document = await api.commitIndexedBook({ kbId: kb.id, bookHash: book.hash, bookTitle: book.title, bookAuthor: book.author, bookFormat: book.format, modelKey: resolved ? buildEmbeddingModelKey(resolved.provider, resolved.model) : kb.embeddingModelKey, embeddingDim, parsingMs: Date.now() - started - embeddingMs, embeddingMs, segments, chunks });
    progress('done', sections.length, sections.length, embeddedChunks, chunks.length, cachedChunks, '索引完成');
    return document;
  } catch (error) {
    const cancelled = signal?.aborted;
    progress(cancelled ? 'cancelled' : 'failed', 0, 0, 0, 0, 0, cancelled ? '索引已取消' : error instanceof Error ? error.message : String(error));
    if (cancelled) await api.upsertKbDocStatus({ kbId: kb.id, bookHash: book.hash, bookTitle: book.title, bookAuthor: book.author, bookFormat: book.format, status: 'pending' });
    else await api.upsertKbDocStatus({ kbId: kb.id, bookHash: book.hash, bookTitle: book.title, bookAuthor: book.author, bookFormat: book.format, status: 'failed', error: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally { foliate?.destroy?.(); }
}

export async function startBackgroundIndexBook(kb: KnowledgeBase, book: Book): Promise<KbDocument | null> {
  const store = useKnowledgeStore.getState(); const controller = new AbortController();
  if (!store.registerJobController(kb.id, book.hash, controller)) return null;
  try {
    const document = await indexBookIntoKb({ kb, book, signal: controller.signal, onProgress: (value) => useKnowledgeStore.getState().setIndexingProgress(value) });
    await useKnowledgeStore.getState().loadKbs(); await useKnowledgeStore.getState().loadKbDocuments(kb.id);
    useAppStore.getState().pushToast({ kind: 'success', title: '索引完成', detail: book.title });
    return document;
  } catch (error) {
    if (controller.signal.aborted) { await useKnowledgeStore.getState().loadKbDocuments(kb.id); return null; }
    useAppStore.getState().pushToast({ kind: 'error', title: '索引失败', detail: error instanceof Error ? error.message : String(error) });
    await useKnowledgeStore.getState().loadKbDocuments(kb.id);
    return null;
  } finally { useKnowledgeStore.getState().unregisterJobController(kb.id, book.hash); }
}
