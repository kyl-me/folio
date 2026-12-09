import type { ReaderSettings } from './reader';

export type ProviderType = 'openai-compatible' | 'ollama';

export type ModelRole = 'llm' | 'embedding' | 'rerank';

export interface ModelProvider {
  id: string;
  name: string;
  type: ProviderType;
  baseUrl: string;
  apiKey: string;
  enabled: boolean;
}

export interface ModelEntry {
  id: string;
  providerId: string;
  role: ModelRole;
  modelName: string;
  displayName: string;
  embeddingDim?: number;
  maxBatchSize?: number;
  queryPrefix?: string;
  documentPrefix?: string;
  contextWindow?: number;
  temperature?: number;
}

export interface AppSettings {
  uiTheme: 'light' | 'dark';
  providers: ModelProvider[];
  models: ModelEntry[];
  defaultLlmModelId?: string;
  defaultEmbeddingModelId?: string;
  defaultRerankModelId?: string;
  reader: ReaderSettings;
}

export interface HttpProxyRequest {
  requestId?: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  url: string;
  headers: Record<string, string>;
  body?: string;
  timeoutSecs?: number;
}

export interface HttpProxyResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export type HttpStreamEvent =
  | { kind: 'headers'; status: number }
  | { kind: 'chunk'; data: string }
  | { kind: 'done' }
  | { kind: 'error'; message: string };
