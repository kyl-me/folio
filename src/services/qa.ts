import { isReadRange } from '@/services/readingBounds';
import type { Book, KnowledgeBase, QaCitation, QaMessage, ReadingProgress, RetrievalConfig } from '@/types';
import { appendQaMessage } from '@/services/tauri';
import { retrieveFromKb } from '@/services/retrieval';
import { streamChat } from '@/services/modelClient';
import { useSettingsStore } from '@/stores/settingsStore';

export interface AskQuestionOptions { sessionId: string; question: string; kb?: KnowledgeBase | null; book?: Book | null; bookProgress?: ReadingProgress | null; spoilerFree: boolean; llmModelId?: string; retrievalOverride?: Partial<RetrievalConfig>; selectedQuote?: string; quoteCfi?: string; history: QaMessage[]; signal?: AbortSignal; onRetrievalDone?: (citations: QaCitation[], degraded: boolean, degradedReason?: string) => void; onToken?: (delta: string, fullText: string) => void; }
export interface AskQuestionResult { userMessage: QaMessage; assistantMessage: QaMessage; citations: QaCitation[]; degraded: boolean; degradedReason?: string; }

export async function askQuestionStream(options: AskQuestionOptions): Promise<AskQuestionResult> {
  const userMessage = await appendQaMessage({ sessionId: options.sessionId, role: 'user', content: options.question });
  let citations: QaCitation[] = []; let degraded = false; let degradedReason: string | undefined;
  const protectedBook = options.spoilerFree && !!options.book;
  const progress = protectedBook && options.bookProgress?.bookHash === options.book?.hash
    ? options.bookProgress : null;
  if (options.kb && (!protectedBook || progress)) {
    const retrieval = await retrieveFromKb({
      kb: options.kb, query: options.question, overrideConfig: options.retrievalOverride,
      bookHash: options.book?.hash, progress: progress ?? undefined, signal: options.signal,
    });
    degraded = retrieval.degraded; degradedReason = retrieval.degradedReason;
    const seen = new Set<string>();
    for (const hit of retrieval.hits) {
      if (seen.has(hit.segmentId)) continue;
      seen.add(hit.segmentId);
      citations.push({ index: citations.length + 1, chunkId: hit.chunkId, segmentId: hit.segmentId, bookHash: hit.bookHash, bookTitle: hit.bookTitle, chapterTitle: hit.chapterTitle, startCfi: hit.startCfi, endCfi: hit.endCfi, excerpt: hit.chunkContent, score: hit.score });
    }
  }
  options.onRetrievalDone?.(citations, degraded, degradedReason);
  const resolved = useSettingsStore.getState().resolveModel(options.llmModelId ?? useSettingsStore.getState().settings.defaultLlmModelId);
  if (!resolved) throw new Error('请先配置可用的对话模型');
  const context = citations.map((citation) => `[${citation.index}] 《${citation.bookTitle}》 - ${citation.chapterTitle}: ${citation.excerpt}`).join('\n\n');
  const quote = !protectedBook || (progress && options.quoteCfi && isReadRange(progress, options.quoteCfi, options.quoteCfi))
    ? options.selectedQuote : undefined;
  const system = [
    '你是 Folio 的阅读助手。请根据提供的资料回答问题；资料不足时明确说明，不要编造引用。',
    context ? `检索资料：\n${context}` : protectedBook ? '没有可引用的已读资料。' : '没有检索到资料，请基于已知内容谨慎回答，并说明依据不足。',
    quote ? `用户选中的原文：\n${quote}` : '',
    protectedBook ? '防剧透模式。只依据本次提供的已读原文作答，禁止用已有知识补全剧情或猜测后文。原文无法直接支持答案时，只回答“已读内容不足，暂时无法回答。”，不要透露答案或暗示后续情节。' : '',
    '引用资料时使用对应的 [编号] 标注。可使用中文或用户问题的语言回答。',
  ].filter(Boolean).join('\n\n');
  // A previous turn may predate a rewind or have been sent with spoilers enabled.
  const recent = (protectedBook ? [] : options.history.slice(-8)).map((message) => ({ role: message.role, content: message.content }));
  let fullText = '';
  await streamChat({ provider: resolved.provider, model: resolved.model, messages: [{ role: 'system', content: system }, ...recent, { role: 'user', content: options.question }], signal: options.signal, onToken: (delta) => { fullText += delta; options.onToken?.(delta, fullText); } });
  options.signal?.throwIfAborted();
  const assistantMessage = await appendQaMessage({ sessionId: options.sessionId, role: 'assistant', content: fullText, citations, modelName: resolved.model.modelName, degraded });
  return { userMessage, assistantMessage, citations, degraded, ...(degradedReason ? { degradedReason } : {}) };
}
