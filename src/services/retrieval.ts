import { isReadRange, readingLimits } from '@/services/readingBounds';
import type { ReadingProgress } from '@/types';
import type { HitTestRecord, KnowledgeBase, RetrievalConfig, RetrievalHit, SearchMethod } from '@/types';
import { DEFAULT_RETRIEVAL_CONFIG } from '@/types';
import { buildEmbeddingModelKey, embedTexts, rerankDocuments } from '@/services/modelClient';
import * as api from '@/services/tauri';
import { useSettingsStore } from '@/stores/settingsStore';

export interface RetrieveOptions { kb: KnowledgeBase; query: string; overrideConfig?: Partial<RetrievalConfig>; bookHash?: string; progress?: ReadingProgress; maxPositionIndex?: number; maxSectionIndex?: number; signal?: AbortSignal; }
export interface RetrieveResult { hits: RetrievalHit[]; candidateCount: number; latencyMs: number; degraded: boolean; degradedReason?: string; effectiveMethod: SearchMethod; }

async function hashQuery(query: string): Promise<string> {
  const data = new TextEncoder().encode(query);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
  }
  let value = 2166136261;
  for (const byte of data) value = Math.imul(value ^ byte, 16777619);
  return (value >>> 0).toString(16).padStart(8, '0');
}

export async function retrieveFromKb(options: RetrieveOptions): Promise<RetrieveResult> {
  const started = Date.now();
  const config = { ...options.kb.retrievalConfig, ...options.overrideConfig };
  let effectiveMethod = config.searchMethod;
  let degraded = false;
  let degradedReason: string | undefined;
  let queryEmbedding: number[] | undefined;
  let modelKey: string | undefined;
  if (effectiveMethod === 'hybrid' || effectiveMethod === 'semantic') {
    const resolved = useSettingsStore.getState().resolveModel(options.kb.embeddingModelId);
    if (!resolved) { degraded = true; degradedReason = '嵌入模型不可用'; effectiveMethod = 'full_text'; }
    else {
      try {
        modelKey = buildEmbeddingModelKey(resolved.provider, resolved.model);
        const qHash = await hashQuery(`${resolved.model.queryPrefix ?? ''}${options.query}`);
        const cached = await api.lookupEmbeddingCache(modelKey, 'query', [qHash]);
        queryEmbedding = cached[0]?.embedding;
        if (!queryEmbedding) {
          queryEmbedding = (await embedTexts(resolved.provider, resolved.model, [options.query], 'query', options.signal))[0];
          if (queryEmbedding) await api.storeEmbeddingCache(modelKey, 'query', queryEmbedding.length, [{ textHash: qHash, embedding: queryEmbedding }]);
        }
      } catch (error) {
        if (options.signal?.aborted) throw error;
        degraded = true; degradedReason = error instanceof Error ? error.message : String(error); effectiveMethod = 'full_text'; queryEmbedding = undefined; modelKey = undefined;
      }
    }
  }
  const useModelRerank = config.rerankEnabled && config.rerankMode === 'rerank_model';
  const { progress } = options;
  if (progress && progress.bookHash !== options.bookHash) throw new Error('书籍与阅读进度不匹配');
  const limits = progress ? await readingLimits(options.kb.id, progress)
    : { maxPositionIndex: options.maxPositionIndex, maxSectionIndex: options.maxSectionIndex };
  const base = await api.hybridSearch({ kbId: options.kb.id, query: options.query, ...(queryEmbedding ? { queryEmbedding } : {}), ...(modelKey ? { modelKey } : {}), ...(options.bookHash ? { bookHash: options.bookHash } : {}), ...limits, searchMethod: effectiveMethod, topK: config.topK, rerankMode: config.rerankMode, vectorWeight: config.vectorWeight, keywordWeight: config.keywordWeight, scoreThresholdEnabled: config.scoreThresholdEnabled, scoreThreshold: config.scoreThreshold, applyFinalThreshold: !useModelRerank });
  // Check again at the network boundary in case indexing changed between the two queries.
  let hits = progress ? base.hits.filter(hit => hit.bookHash === progress.bookHash &&
    (hit.sectionIndex < progress.sectionIndex || (hit.sectionIndex === progress.sectionIndex
      && isReadRange(progress, hit.startCfi, hit.endCfi)))) : base.hits;
  if (useModelRerank && hits.length) {
    const rerank = useSettingsStore.getState().resolveModel(config.rerankModelId ?? useSettingsStore.getState().settings.defaultRerankModelId);
    if (!rerank) { degraded = true; degradedReason = '重排模型不可用'; }
    else {
      try {
        const scored = await rerankDocuments(rerank.provider, rerank.model, options.query, hits.map((hit) => hit.chunkContent), hits.length, options.signal);
        hits = scored.flatMap((item) => {
          const hit = hits[item.index];
          if (!hit || (config.scoreThresholdEnabled && item.score < config.scoreThreshold)) return [];
          return [{ ...hit, score: item.score, rerankScore: item.score }];
        }).sort((a, b) => b.score - a.score);
      } catch (error) { if (options.signal?.aborted) throw error; degraded = true; degradedReason = error instanceof Error ? error.message : String(error); }
    }
  }
  const seen = new Set<string>();
  hits = hits.filter(hit => {
    if (seen.has(hit.segmentId) || (config.scoreThresholdEnabled && hit.score < config.scoreThreshold)) return false;
    seen.add(hit.segmentId);
    return true;
  }).slice(0, config.topK);
  return { hits, candidateCount: base.candidateCount, latencyMs: Date.now() - started, degraded, ...(degradedReason ? { degradedReason } : {}), effectiveMethod };
}

export async function runHitTest(kb: KnowledgeBase, query: string, overrideConfig?: Partial<RetrievalConfig>): Promise<{ result: RetrieveResult; record: HitTestRecord }> {
  const result = await retrieveFromKb({ kb, query, overrideConfig });
  const record = await api.recordHitTest({ kbId: kb.id, query, searchMethod: result.effectiveMethod, resultCount: result.hits.length, ...(result.hits[0] ? { topScore: result.hits[0].score } : {}), degraded: result.degraded, latencyMs: result.latencyMs });
  return { result, record };
}
