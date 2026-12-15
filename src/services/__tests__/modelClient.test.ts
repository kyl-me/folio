import { describe, expect, it, vi, afterEach } from 'vitest';
import { rerankDocuments, joinApiUrl, parseOllamaNdjsonLines, parseRerankResponse, parseSseLines } from '@/services/modelClient';

describe('model API URL construction', () => {
  it('adds v1 to bare hosts and preserves existing API roots', () => {
    expect(joinApiUrl('https://api.example.com/', '/models')).toBe('https://api.example.com/v1/models');
    expect(joinApiUrl('https://api.example.com/v1/', 'embeddings')).toBe('https://api.example.com/v1/embeddings');
    expect(joinApiUrl('https://api.example.com/compatible-mode/v1', '/rerank')).toBe('https://api.example.com/compatible-mode/v1/rerank');
    expect(joinApiUrl('https://api.example.com/v1beta', '/models')).toBe('https://api.example.com/v1beta/models');
    expect(joinApiUrl('https://api.example.com/api', '/models')).toBe('https://api.example.com/api/models');
  });
});

describe('stream parsers', () => {
  it('keeps incomplete SSE event data for the next transport chunk', () => {
    expect(parseSseLines('data: {"choices":[]}\n\ndata: [DO')).toEqual({ events: ['{"choices":[]}'], remainder: 'data: [DO' });
    expect(parseSseLines('data: [DONE]\n\n')).toEqual({ events: ['[DONE]'], remainder: '' });
  });

  it('parses complete NDJSON events and retains a partial line', () => {
    expect(parseOllamaNdjsonLines('{"message":{"content":"hi"}}\n{"done":true}\n{"mes')).toEqual({ events: [{ message: { content: 'hi' } }, { done: true }], remainder: '{"mes' });
  });
});

describe('rerank response parsing', () => {
  it('supports Cohere, Jina, SiliconFlow, and vLLM-shaped score fields', () => {
    expect(parseRerankResponse({ results: [{ index: 2, relevance_score: 0.8 }, { index: 1, score: 0.5 }] })).toEqual([{ index: 2, score: 0.8 }, { index: 1, score: 0.5 }]);
    expect(parseRerankResponse({ data: [{ index: 0, score: 0.91 }, { index: 3, relevance_score: 0.4 }] })).toEqual([{ index: 0, score: 0.91 }, { index: 3, score: 0.4 }]);
    expect(parseRerankResponse({ results: [{ index: 'bad', score: 1 }] })).toEqual([]);
  });
});

afterEach(() => { vi.unstubAllGlobals(); });

describe('rerank transport', () => {
  const provider = { id: 'p', name: 'test', type: 'openai-compatible' as const, enabled: true, apiKey: '',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/' };
  const model = { id: 'm', providerId: 'p', modelName: 'qwen3.7-text-rerank', displayName: '', role: 'rerank' as const };

  it('uses the native DashScope envelope on the configured host', async () => {
    const post = vi.fn().mockResolvedValue(new Response(JSON.stringify({ output: { results: [{ index: 1, relevance_score: 0.81 }] } })));
    vi.stubGlobal('fetch', post);
    expect(await rerankDocuments(provider, model, 'q', ['a', 'b'], 3)).toEqual([{ index: 1, score: 0.81 }]);
    expect(post.mock.calls[0][0]).toBe('https://dashscope.aliyuncs.com/api/v1/services/rerank/text-rerank/text-rerank');
    expect(JSON.parse(post.mock.calls[0][1].body)).toEqual({ model: model.modelName, input: { query: 'q', documents: ['a', 'b'] },
      parameters: { top_n: 2, return_documents: false } });
  });

  it('preserves third-party routes and rejects unusable results for fallback', async () => {
    const post = vi.fn().mockResolvedValue(new Response('{"results":[{"index":2,"score":1}]}'));
    vi.stubGlobal('fetch', post);
    const baseUrl = 'https://example.com/compatible-mode/v1';
    await expect(rerankDocuments({ ...provider, baseUrl }, model, 'q', ['a'])).rejects.toThrow('重排');
    expect(post.mock.calls[0][0]).toBe(baseUrl + '/rerank');
    expect(JSON.parse(post.mock.calls[0][1].body).query).toBe('q');
  });
});
