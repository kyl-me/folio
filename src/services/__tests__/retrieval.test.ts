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
