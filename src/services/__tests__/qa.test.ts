import { afterEach, expect, it, vi } from 'vitest';
import { askQuestionStream } from '@/services/qa';
import * as api from '@/services/tauri';
import * as client from '@/services/modelClient';
import { useSettingsStore } from '@/stores/settingsStore';
import type { Book, QaMessage } from '@/types';

const initial = useSettingsStore.getState().settings;
afterEach(() => {
  vi.restoreAllMocks();
  useSettingsStore.setState({ settings: initial });
});

it.each([true, false])('protects against stale history and a selection after rewinding (protection %s)', async spoilerFree => {
  useSettingsStore.setState({ settings: { ...initial, defaultLlmModelId: 'model',
    providers: [{ id: 'p', name: 'test', type: 'openai-compatible', baseUrl: 'http://localhost', apiKey: '', enabled: true }],
    models: [{ id: 'model', providerId: 'p', role: 'llm', modelName: 'test', displayName: 'test' }] } });
  const previous: QaMessage = { id: 'a', sessionId: 's', role: 'assistant', content: '六耳猕猴', citations: [], createdAt: 0 };
  vi.spyOn(api, 'appendQaMessage').mockImplementation(async message => ({ ...previous, ...message }));
  const stream = vi.spyOn(client, 'streamChat').mockResolvedValue('');
  await askQuestionStream({ sessionId: 's', question: '他的真身是什么？', book: { hash: 'b' } as Book,
    bookProgress: { bookHash: 'b', sectionIndex: 36, cfi: 'epubcfi(/6/74!/4,/2[a035],/10/1:277)', fraction: 0.29, updatedAt: 0 },
    history: [previous], spoilerFree, selectedQuote: '白骨夫人', quoteCfi: 'epubcfi(/6/74!/4/62/3:172)' });
  const sent = JSON.stringify(stream.mock.calls[0][0].messages);
  expect(sent.includes('白骨夫人')).toBe(!spoilerFree);
  expect(sent.includes('六耳猕猴')).toBe(!spoilerFree);
});
