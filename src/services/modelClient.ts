import type { HttpProxyRequest, HttpProxyResponse, HttpStreamEvent, ModelEntry, ModelProvider } from '@/types';
import { httpProxyCancel, httpProxyRequest, httpProxyStream, isTauriRuntime } from '@/services/tauri';

export interface ChatMessageParam { role: 'system' | 'user' | 'assistant'; content: string; }
export interface RerankResultItem { index: number; score: number; }
export interface ProviderTestResult { ok: boolean; latencyMs: number; models: string[]; error?: string; }

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

/** Paths are appended to an API root if present; bare hostnames receive /v1. */
export function joinApiUrl(baseUrl: string, path: string): string {
  const base = normalizeBaseUrl(baseUrl);
  const suffix = path.startsWith('/') ? path : `/${path}`;
  if (/\/(?:v1|v1beta|api)$/i.test(base)) return `${base}${suffix}`;
  const parsed = new URL(base);
  return parsed.pathname === '' || parsed.pathname === '/' ? `${base}/v1${suffix}` : `${base}${suffix}`;
}

export function buildEmbeddingModelKey(provider: ModelProvider, model: ModelEntry): string {
  return `${provider.type}:${provider.id}:${model.modelName}`;
}

function headers(provider: ModelProvider): Record<string, string> {
  return { 'Content-Type': 'application/json', ...(provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {}) };
}

async function requestJson(provider: ModelProvider, method: 'GET' | 'POST', url: string, body?: unknown, signal?: AbortSignal): Promise<unknown> {
  if (signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
  const request: HttpProxyRequest = { method, url, headers: headers(provider), ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  let status: number;
  let text: string;
  if (isTauriRuntime()) {
    const response: HttpProxyResponse = await httpProxyRequest(request);
    status = response.status;
    text = response.body;
  } else {
    const response = await fetch(url, { method, headers: request.headers, ...(request.body ? { body: request.body } : {}), signal });
    status = response.status;
    text = await response.text();
  }
  if (status < 200 || status >= 300) throw new Error(`HTTP ${status} from ${url}${text ? `: ${text}` : ''}`);
  try { return JSON.parse(text) as unknown; } catch { throw new Error(`Invalid JSON response from ${url}`); }
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
}

export async function testProviderConnection(provider: ModelProvider): Promise<ProviderTestResult> {
  const started = Date.now();
  try {
    const result = await discoverProviderModels(provider);
    return { ok: true, latencyMs: Date.now() - started, models: result };
  } catch (error) {
    return { ok: false, latencyMs: Date.now() - started, models: [], error: error instanceof Error ? error.message : String(error) };
  }
}

export async function discoverProviderModels(provider: ModelProvider): Promise<string[]> {
  const url = provider.type === 'ollama' ? `${normalizeBaseUrl(provider.baseUrl)}/api/tags` : joinApiUrl(provider.baseUrl, '/models');
  const result = record(await requestJson(provider, 'GET', url));
  const list = provider.type === 'ollama' ? result.models : result.data;
  if (!Array.isArray(list)) throw new Error('Model list response has no models array');
  return list.flatMap((item) => {
    const name = record(item).name ?? record(item).id;
    return typeof name === 'string' ? [name] : [];
  });
}

export async function embedTexts(provider: ModelProvider, model: ModelEntry, texts: string[], inputType: 'document' | 'query', signal?: AbortSignal): Promise<number[][]> {
  const prefix = inputType === 'query' ? model.queryPrefix ?? '' : model.documentPrefix ?? '';
  const input = texts.map((text) => `${prefix}${text}`);
  let vectors: number[][];
  if (provider.type === 'ollama') {
    const url = `${normalizeBaseUrl(provider.baseUrl)}/api/embed`;
    let result: Record<string, unknown>;
    try { result = record(await requestJson(provider, 'POST', url, { model: model.modelName, input }, signal)); }
    catch (error) {
      if (!(error instanceof Error) || !error.message.includes('HTTP 404')) throw error;
      vectors = [];
      for (const prompt of input) {
        const fallback = record(await requestJson(provider, 'POST', `${normalizeBaseUrl(provider.baseUrl)}/api/embeddings`, { model: model.modelName, prompt }, signal));
        if (!Array.isArray(fallback.embedding)) throw new Error('Invalid Ollama embedding response');
        vectors.push(fallback.embedding.filter((v): v is number => typeof v === 'number'));
      }
      return validateVectors(vectors, texts.length);
    }
    if (!Array.isArray(result.embeddings)) throw new Error('Invalid Ollama embedding response');
    vectors = result.embeddings.map((v) => Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : []);
  } else {
    const result = record(await requestJson(provider, 'POST', joinApiUrl(provider.baseUrl, '/embeddings'), { model: model.modelName, input }, signal));
    if (!Array.isArray(result.data)) throw new Error('Invalid embeddings response: data array missing');
    const sorted = result.data.map((item) => record(item)).sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0));
    vectors = sorted.map((item) => Array.isArray(item.embedding) ? item.embedding.filter((v): v is number => typeof v === 'number') : []);
  }
  return validateVectors(vectors, texts.length);
}

function validateVectors(vectors: number[][], expected: number): number[][] {
  if (vectors.length !== expected || vectors.some((v) => v.length === 0)) throw new Error(`Embedding response returned ${vectors.length} vectors for ${expected} texts`);
  return vectors;
}

export function parseRerankResponse(input: unknown): RerankResultItem[] {
  const root = record(input);
  const nested = record(root.output).results;
  const entries = Array.isArray(nested) ? nested : Array.isArray(root.results) ? root.results : Array.isArray(root.data) ? root.data : [];
  return entries.flatMap((entry) => {
    const item = record(entry);
    const score = item.relevance_score ?? item.score;
    return typeof item.index === 'number' && Number.isSafeInteger(item.index) && item.index >= 0 && typeof score === 'number' && Number.isFinite(score) ? [{ index: item.index, score }] : [];
  });
}

export async function rerankDocuments(provider: ModelProvider, model: ModelEntry, query: string, documents: string[], topN = documents.length, signal?: AbortSignal): Promise<RerankResultItem[]> {
  if (documents.length === 0 || topN < 1) return [];
  const base = new URL(normalizeBaseUrl(provider.baseUrl));
  const dashScope = provider.type !== 'ollama'
    && /^(?:dashscope(?:-intl|-us)?\.aliyuncs\.com|[\w-]+\.[\w-]+\.maas\.aliyuncs\.com)$/i.test(base.hostname)
    && /^\/(?:compatible-(?:mode|api)\/v1|api\/v1|v1)?$/.test(base.pathname);
  const url = dashScope ? `${base.origin}/api/v1/services/rerank/text-rerank/text-rerank`
    : provider.type === 'ollama' ? `${normalizeBaseUrl(provider.baseUrl)}/api/rerank` : joinApiUrl(provider.baseUrl, '/rerank');
  const parameters = { top_n: Math.min(topN, documents.length), return_documents: false };
  const body = dashScope
    ? { model: model.modelName, input: { query, documents }, parameters }
    : { model: model.modelName, query, documents, ...parameters };
  const result = await requestJson(provider, 'POST', url, body, signal);
  const scores = parseRerankResponse(result);
  if (!scores.length || scores.some(({ index }) => index >= documents.length)
    || new Set(scores.map(({ index }) => index)).size !== scores.length) {
    throw new Error('重排模型未返回有效的文档索引和分数');
  }
  return scores;
}

export function parseSseLines(buffer: string): { events: string[]; remainder: string } {
  const normalized = buffer.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const parts = normalized.split('\n\n');
  const remainder = parts.pop() ?? '';
  return { events: parts.flatMap((event) => event.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart())), remainder };
}

export function parseOllamaNdjsonLines(buffer: string): { events: unknown[]; remainder: string } {
  const lines = buffer.split(/\r?\n/);
  const remainder = lines.pop() ?? '';
  const events: unknown[] = [];
  for (const line of lines) if (line.trim()) { try { events.push(JSON.parse(line) as unknown); } catch { throw new Error('Invalid Ollama stream JSON'); } }
  return { events, remainder };
}

export async function streamChat(params: { provider: ModelProvider; model: ModelEntry; messages: ChatMessageParam[]; temperature?: number; signal?: AbortSignal; onToken: (delta: string) => void }): Promise<string> {
  const { provider, model, messages, signal, onToken } = params;
  const ollama = provider.type === 'ollama';
  const url = ollama ? `${normalizeBaseUrl(provider.baseUrl)}/api/chat` : joinApiUrl(provider.baseUrl, '/chat/completions');
  const requestId = crypto.randomUUID();
  const request: HttpProxyRequest = { requestId, method: 'POST', url, headers: headers(provider), body: JSON.stringify(ollama ? { model: model.modelName, messages, stream: true, ...(params.temperature === undefined ? {} : { options: { temperature: params.temperature } }) } : { model: model.modelName, messages, stream: true, ...(params.temperature === undefined ? {} : { temperature: params.temperature }) }) };
  let full = '';
  const consume = (raw: string): void => {
    if (raw === '[DONE]') return;
    let parsed: unknown;
    try { parsed = JSON.parse(raw) as unknown; } catch { throw new Error('Invalid JSON in model stream'); }
    const data = record(parsed);
    if (ollama) {
      const delta = record(data.message).content;
      if (typeof delta === 'string' && delta) { full += delta; onToken(delta); }
      return;
    }
    const choices = data.choices;
    if (!Array.isArray(choices)) return;
    const delta = record(record(choices[0]).delta).content;
    if (typeof delta === 'string' && delta) { full += delta; onToken(delta); }
  };
  if (signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
  if (isTauriRuntime()) {
    let buffer = '';
    let streamError: unknown;
    const abort = (): void => { void httpProxyCancel(requestId); };
    signal?.addEventListener('abort', abort, { once: true });
    try {
      await httpProxyStream(request, (event: HttpStreamEvent) => {
        if (event.kind === 'error') { streamError = new Error(event.message); return; }
        if (streamError || signal?.aborted || event.kind !== 'chunk') return;
        try {
        buffer += event.data;
        if (ollama) { const parsed = parseOllamaNdjsonLines(buffer); buffer = parsed.remainder; parsed.events.forEach((x) => consume(JSON.stringify(x))); }
        else { const parsed = parseSseLines(buffer); buffer = parsed.remainder; parsed.events.filter((x) => x !== '[DONE]').forEach(consume); }
        } catch (error) { streamError = error; }
      });
      signal?.throwIfAborted();
      if (streamError) throw streamError;
      if (buffer.trim()) consume(ollama ? buffer.trim() : buffer.replace(/^data:\s*/, '').trim());
    } finally { signal?.removeEventListener('abort', abort); }
  } else {
    const response = await fetch(url, { method: 'POST', headers: request.headers, body: request.body, signal });
    if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
    if (!response.body) throw new Error('Streaming response body is unavailable');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        if (ollama) { const parsed = parseOllamaNdjsonLines(buffer); buffer = parsed.remainder; parsed.events.forEach((x) => consume(JSON.stringify(x))); }
        else { const parsed = parseSseLines(buffer); buffer = parsed.remainder; parsed.events.filter((x) => x !== '[DONE]').forEach(consume); }
        if (done && buffer.trim()) consume(ollama ? buffer.trim() : buffer.replace(/^data:\s*/, '').trim());
        if (done) break;
      }
    } finally { if (signal?.aborted) await reader.cancel(); }
  }
  return full;
}
