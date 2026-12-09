import { describe, expect, it } from 'vitest';
import { joinApiUrl, parseOllamaNdjsonLines, parseRerankResponse, parseSseLines } from '@/services/modelClient';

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
