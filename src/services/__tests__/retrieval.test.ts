import { bookmarkOnPage, readingLimits, isReadRange } from '@/services/readingBounds';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RETRIEVAL_CONFIG, type KnowledgeBase, type RetrievalHit } from '@/types';
import * as api from '@/services/tauri';
import * as modelClient from '@/services/modelClient';
import { retrieveFromKb } from '@/services/retrieval';
import { useSettingsStore } from '@/stores/settingsStore';

const kb: KnowledgeBase = {
  id: 'kb', name: 'test', description: '', embeddingModelId: '',
  embeddingModelKey: '', embeddingDim: 0, chunkSize: 100, chunkOverlap: 10,
  parentChunkSize: 300, parentMode: 'paragraph', docCount: 1,
  totalChunks: 4, totalTokens: 40, createdAt: 0, updatedAt: 0,
  retrievalConfig: {
    ...DEFAULT_RETRIEVAL_CONFIG, searchMethod: 'full_text',
    rerankEnabled: true, rerankMode: 'rerank_model', rerankModelId: 'reranker',
    topK: 2, scoreThresholdEnabled: true, scoreThreshold: 0.5,
  },
};

const candidates: RetrievalHit[] = [0.9, 0.8, 0.7, 0.2].map((score, index) => ({
  chunkId: String(index), segmentId: String(index), docId: 'doc',
  kbId: kb.id, bookHash: 'book', bookTitle: 'Book', chapterTitle: 'Chapter',
  sectionIndex: 0, positionIndex: index, startCfi: '', endCfi: '',
  chunkContent: 'text', segmentContent: 'text', score,
}));

const initialSettings = useSettingsStore.getState().settings;

afterEach(() => {
  vi.restoreAllMocks();
  useSettingsStore.setState({ settings: initialSettings });
});

describe('external reranker fallback', () => {
  it.each(['missing', 'failed'] as const)('enforces threshold and top K when reranker is %s', async (condition) => {
    const search = vi.spyOn(api, 'hybridSearch').mockResolvedValue({
      hits: candidates, candidateCount: candidates.length, latencyMs: 1,
    });

    if (condition === 'failed') {
      useSettingsStore.setState({
        settings: {
          ...initialSettings,
          providers: [{ id: 'provider', name: 'test', type: 'openai-compatible', baseUrl: 'http://localhost', apiKey: '', enabled: true }],
          models: [{ id: 'reranker', providerId: 'provider', role: 'rerank', modelName: 'test', displayName: 'test' }],
        },
      });
      vi.spyOn(modelClient, 'rerankDocuments').mockRejectedValue(new Error('unavailable'));
    }

    const result = await retrieveFromKb({ kb, query: 'test' });
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ applyFinalThreshold: false }));
    expect(result.degraded).toBe(true);
    expect(result.hits.map((hit) => hit.score)).toEqual([0.9, 0.8]);

    const thresholdOnly = await retrieveFromKb({ kb, query: 'test', overrideConfig: { topK: 4 } });
    expect(thresholdOnly.hits.map((hit) => hit.score)).toEqual([0.9, 0.8, 0.7]);
  });
});

const progress = { bookHash: 'book', sectionIndex: 36, fraction: 0.29, updatedAt: 0,
  cfi: 'epubcfi(/6/74!/4,/2[a035],/10/1:277)' };
const start = 'epubcfi(/6/74!/4/1:0)';
const edge = 'epubcfi(/6/74!/4/10/1:277)';
const unread = 'epubcfi(/6/74!/4/62/3:172)';

describe('chapter reading boundaries', () => {
  it('uses the visible range end, with numeric steps and character offsets', () => {
    expect(isReadRange(progress, start, edge)).toBe(true);
    expect(isReadRange(progress, start, edge.replace('277', '278'))).toBe(false);
    expect(isReadRange(progress, start, 'epubcfi(/6/74!/4/9:1)')).toBe(true);
    for (const end of [unread, '', 'epubcfi(/6/74!)', 'epubcfi(/6/72!/4/3:1)']) {
      expect(isReadRange(progress, start, end)).toBe(false);
    }
    expect(isReadRange({ ...progress, cfi: 'broken' }, start, edge)).toBe(false);
  });

  it('keeps a bookmark when its anchor falls on a reflowed page', () => {
    expect(bookmarkOnPage('epubcfi(/6/74!/4,/4/1:3,/12/1:0)', progress.cfi)).toBe(true);
    expect(bookmarkOnPage(edge, progress.cfi)).toBe(false);
  });

  it('excludes the chapter if even the first chunk crosses the boundary', async () => {
    vi.spyOn(api, 'sectionChunkBounds').mockResolvedValue([[328, start, 'epubcfi(/6/74!/4/13:1)']]);
    expect((await readingLimits('kb', progress)).maxSectionIndex).toBe(35);
  });

  it('removes unread text before reranking and chooses among siblings before deduplication', async () => {
    vi.spyOn(api, 'sectionChunkBounds').mockResolvedValue([[328, start, edge], [329, start, unread]]);
    const search = vi.spyOn(api, 'hybridSearch').mockResolvedValue({ candidateCount: 4, latencyMs: 1,
      hits: candidates.map((hit, i) => ({ ...hit, segmentId: i < 2 ? 'same' : hit.segmentId,
        sectionIndex: i < 2 ? 35 : 36, startCfi: start, endCfi: i === 3 ? unread : edge, chunkContent: String(i) })) });
    useSettingsStore.setState({ settings: { ...initialSettings,
      providers: [{ id: 'p', name: 'test', type: 'openai-compatible', baseUrl: 'http://localhost', apiKey: '', enabled: true }],
      models: [{ id: 'reranker', providerId: 'p', role: 'rerank', modelName: 'test', displayName: 'test' }] } });
    const rank = vi.spyOn(modelClient, 'rerankDocuments').mockResolvedValue([
      { index: 1, score: 1 }, { index: 0, score: 0.9 }, { index: 2, score: 0.8 }]);
    const result = await retrieveFromKb({ kb, query: 'q', bookHash: 'book', progress });
    expect(search.mock.calls[0][0]).toMatchObject({ maxSectionIndex: 36, maxPositionIndex: 328 });
    expect(rank.mock.calls[0][3]).toEqual(['0', '1', '2']);
    expect(result.hits.map(hit => hit.chunkId)).toEqual(['1', '2']);
  });
});
