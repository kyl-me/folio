export type ParentMode = 'paragraph' | 'full_doc' | 'none';

export type SearchMethod = 'hybrid' | 'semantic' | 'full_text';

export type RerankMode = 'rerank_model' | 'weighted_score' | 'rrf';

export type KbDocStatus = 'pending' | 'indexing' | 'indexed' | 'failed' | 'empty';

export interface RetrievalConfig {
  searchMethod: SearchMethod;
  topK: number;
  scoreThresholdEnabled: boolean;
  scoreThreshold: number;
  rerankEnabled: boolean;
  rerankMode: RerankMode;
  rerankModelId?: string;
  vectorWeight: number;
  keywordWeight: number;
}

export const DEFAULT_RETRIEVAL_CONFIG: RetrievalConfig = {
  searchMethod: 'hybrid',
  topK: 6,
  scoreThresholdEnabled: false,
  scoreThreshold: 0.35,
  rerankEnabled: false,
  rerankMode: 'rrf',
  vectorWeight: 0.7,
  keywordWeight: 0.3,
};

export interface KnowledgeBase {
  id: string;
  name: string;
  description: string;
  embeddingModelId: string;
  embeddingModelKey: string;
  embeddingDim: number;
  chunkSize: number;
  chunkOverlap: number;
  parentChunkSize: number;
  parentMode: ParentMode;
  retrievalConfig: RetrievalConfig;
  docCount: number;
  totalChunks: number;
  totalTokens: number;
  createdAt: number;
  updatedAt: number;
}

export interface CreateKbInput {
  name: string;
  description: string;
  embeddingModelId: string;
  embeddingModelKey: string;
  embeddingDim: number;
  chunkSize: number;
  chunkOverlap: number;
  parentChunkSize: number;
  parentMode: ParentMode;
  retrievalConfig?: RetrievalConfig;
}

export interface UpdateKbInput {
  name?: string;
  description?: string;
  embeddingModelId?: string;
  embeddingModelKey?: string;
  embeddingDim?: number;
  chunkSize?: number;
  chunkOverlap?: number;
  parentChunkSize?: number;
  parentMode?: ParentMode;
  retrievalConfig?: RetrievalConfig;
}

export interface KbDocument {
  id: string;
  kbId: string;
  bookHash: string;
  bookTitle: string;
  bookAuthor: string;
  bookFormat: string;
  status: KbDocStatus;
  enabled: boolean;
  segmentCount: number;
  chunkCount: number;
  tokenCount: number;
  parsingMs?: number;
  embeddingMs?: number;
  indexedAt?: number;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

export interface UpsertKbDocStatusInput {
  kbId: string;
  bookHash: string;
  bookTitle: string;
  bookAuthor: string;
  bookFormat: string;
  status: KbDocStatus;
  error?: string;
}

export interface KbSegment {
  id: string;
  kbId: string;
  docId: string;
  bookHash: string;
  sectionIndex: number;
  chapterTitle: string;
  startCfi: string;
  endCfi: string;
  positionIndex: number;
  content: string;
  tokenCount: number;
  enabled: boolean;
  chunks?: KbChunk[];
}

export interface KbChunk {
  id: string;
  segmentId: string;
  kbId: string;
  docId: string;
  bookHash: string;
  sectionIndex: number;
  chapterTitle: string;
  startCfi: string;
  endCfi: string;
  positionIndex: number;
  content: string;
  tokenCount: number;
}

export interface SegmentPage {
  segments: KbSegment[];
  total: number;
}

export interface CommitSegmentInput {
  id: string;
  sectionIndex: number;
  chapterTitle: string;
  startCfi: string;
  endCfi: string;
  positionIndex: number;
  content: string;
  tokenCount: number;
}

export interface CommitChunkInput {
  id: string;
  segmentId: string;
  sectionIndex: number;
  chapterTitle: string;
  startCfi: string;
  endCfi: string;
  positionIndex: number;
  content: string;
  tokenCount: number;
  embedding?: number[];
}

export interface CommitIndexedBookInput {
  kbId: string;
  bookHash: string;
  bookTitle: string;
  bookAuthor: string;
  bookFormat: string;
  modelKey: string;
  embeddingDim: number;
  parsingMs: number;
  embeddingMs: number;
  segments: CommitSegmentInput[];
  chunks: CommitChunkInput[];
}

export interface CachedEmbeddingItem {
  textHash: string;
  embedding: number[];
}

export interface StoreEmbeddingCacheItem {
  textHash: string;
  embedding: number[];
}

export interface HybridSearchInput {
  kbId: string;
  query: string;
  queryEmbedding?: number[];
  modelKey?: string;
  bookHash?: string;
  maxPositionIndex?: number;
  maxSectionIndex?: number;
  searchMethod: SearchMethod;
  topK: number;
  candidateMultiplier?: number;
  rerankMode: RerankMode;
  vectorWeight: number;
  keywordWeight: number;
  scoreThresholdEnabled: boolean;
  scoreThreshold: number;
  applyFinalThreshold: boolean;
}

export interface RetrievalHit {
  chunkId: string;
  segmentId: string;
  docId: string;
  kbId: string;
  bookHash: string;
  bookTitle: string;
  chapterTitle: string;
  sectionIndex: number;
  startCfi: string;
  endCfi: string;
  positionIndex: number;
  chunkContent: string;
  segmentContent: string;
  score: number;
  vectorScore?: number;
  keywordScore?: number;
  rerankScore?: number;
}

export interface HybridSearchOutput {
  hits: RetrievalHit[];
  candidateCount: number;
  latencyMs: number;
}

export interface HitTestRecord {
  id: string;
  kbId: string;
  query: string;
  searchMethod: SearchMethod;
  resultCount: number;
  topScore?: number;
  degraded: boolean;
  latencyMs: number;
  createdAt: number;
}

export interface RecordHitTestInput {
  kbId: string;
  query: string;
  searchMethod: SearchMethod;
  resultCount: number;
  topScore?: number;
  degraded: boolean;
  latencyMs: number;
}

export interface IndexingProgress {
  kbId: string;
  bookHash: string;
  stage: 'parsing' | 'chunking' | 'embedding' | 'writing' | 'done' | 'failed' | 'cancelled';
  currentSection: number;
  totalSections: number;
  embeddedChunks: number;
  totalChunks: number;
  cachedChunks: number;
  message: string;
}

export interface QaCitation {
  index: number;
  chunkId: string;
  segmentId: string;
  bookHash: string;
  bookTitle: string;
  chapterTitle: string;
  startCfi: string;
  endCfi: string;
  excerpt: string;
  score: number;
}

export interface QaSession {
  id: string;
  kbId?: string;
  bookHash?: string;
  title: string;
  spoilerFree: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CreateQaSessionInput {
  kbId?: string;
  bookHash?: string;
  title: string;
  spoilerFree?: boolean;
}

export interface QaMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  citations: QaCitation[];
  modelName?: string;
  degraded?: boolean;
  createdAt: number;
}

export interface AppendQaMessageInput {
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: QaCitation[];
  modelName?: string;
  degraded?: boolean;
}

export interface StorageStats {
  dataDir: string;
  booksCount: number;
  booksBytes: number;
  dbBytes: number;
  embeddingCacheEntries: number;
}
