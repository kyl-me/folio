import { confirm as confirmDialog } from '@tauri-apps/plugin-dialog';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronDown, MessageCircle, MoreHorizontal, Plus, Send, Settings2, Square, Trash2 } from 'lucide-react';
import type { Book, KnowledgeBase, QaMessage, QaSession, RetrievalConfig } from '@/types';
import { DEFAULT_RETRIEVAL_CONFIG } from '@/types';
import * as api from '@/services/tauri';
import { askQuestionStream } from '@/services/qa';
import { useAppStore } from '@/stores/appStore';
import { useKnowledgeStore } from '@/stores/knowledgeStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { RetrievalSettings } from '@/components/knowledge/RetrievalSettings';
import { CitationBadges } from './CitationBadges';

export function QaWorkbench() {
  const { selectedKbId, setActiveTab } = useAppStore();
  const kbs = useKnowledgeStore((state) => state.kbs);
  const docsByKb = useKnowledgeStore((state) => state.docsByKb);
  const loadKbs = useKnowledgeStore((state) => state.loadKbs);
  const loadKbDocuments = useKnowledgeStore((state) => state.loadKbDocuments);
  const books = useLibraryStore((state) => state.books);
  const { getModelsByRole, settings } = useSettingsStore();
  const llmModels = getModelsByRole('llm');
  const [sessions, setSessions] = useState<QaSession[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<QaMessage[]>([]);
  const [selectedKb, setSelectedKb] = useState<KnowledgeBase | null>(null);
  const [selectedBookHash, setSelectedBookHash] = useState('');
  const [llmModelId, setLlmModelId] = useState(settings.defaultLlmModelId ?? '');
  const [spoilerFree, setSpoilerFree] = useState(true);
  const [query, setQuery] = useState('');
  const [streamingText, setStreamingText] = useState('');
  const [streamingCitations, setStreamingCitations] = useState<QaMessage['citations']>([]);
  const [streamingDegraded, setStreamingDegraded] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [retrievalOverride, setRetrievalOverride] = useState<RetrievalConfig>({ ...DEFAULT_RETRIEVAL_CONFIG });
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => { void loadKbs(); void api.listQaSessions().then(setSessions); }, [loadKbs]);
  useEffect(() => { const kb = kbs.find((item) => item.id === selectedKbId) ?? null; setSelectedKb(kb); if (kb) void loadKbDocuments(kb.id); }, [kbs, loadKbDocuments, selectedKbId]);
  useEffect(() => { if (!selectedKb) return; void loadKbDocuments(selectedKb.id); setRetrievalOverride({ ...selectedKb.retrievalConfig }); }, [selectedKb, loadKbDocuments]);
  useEffect(() => { let cancelled = false; if (sessionId) void api.listQaMessages(sessionId).then((items) => { if (!cancelled) setMessages(items); }); else setMessages([]); return () => { cancelled = true; }; }, [sessionId]);
  useEffect(() => { const session = sessions.find((item) => item.id === sessionId); if (session) { setSpoilerFree(session.spoilerFree); setSelectedBookHash(session.bookHash ?? ''); setSelectedKb(kbs.find((item) => item.id === session.kbId) ?? null); } }, [sessionId]);
  useEffect(() => { const node = scrollRef.current; if (node) node.scrollTop = node.scrollHeight; }, [messages, streamingText]);

  const currentSession = sessions.find((item) => item.id === sessionId) ?? null;
  const availableBooks = useMemo(() => selectedKb ? (docsByKb[selectedKb.id] ?? []).map((doc) => books.find((book) => book.hash === doc.bookHash)).filter((book): book is Book => Boolean(book)) : [], [books, docsByKb, selectedKb]);
  const selectedBook = books.find((book) => book.hash === selectedBookHash) ?? null;

  const newSession = async () => { const session = await api.createQaSession({ kbId: selectedKb?.id, bookHash: selectedBookHash || undefined, title: '新对话', spoilerFree: true }); setSessions((items) => [session, ...items]); setSessionId(session.id); };
  const send = async () => {
    const question = query.trim();
    if (!question || busy || !llmModelId) return;
    let activeId = sessionId;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError('');
    setQuery('');
    setStreamingText('');
    setStreamingCitations([]);
    setStreamingDegraded(false);
    try {
      if (!activeId) {
        const session = await api.createQaSession({ kbId: selectedKb?.id, bookHash: selectedBookHash || undefined, title: question.slice(0, 28), spoilerFree });
        setSessions((items) => [session, ...items]);
        activeId = session.id;
        setSessionId(activeId);
      }
      const bookProgress = selectedBook && spoilerFree ? await api.getReadingProgress(selectedBook.hash) : null;
      await askQuestionStream({ sessionId: activeId, question, kb: selectedKb, book: selectedBook, bookProgress, spoilerFree, llmModelId, retrievalOverride, history: messages, signal: controller.signal, onRetrievalDone: (citations, degraded) => { setStreamingCitations(citations); setStreamingDegraded(degraded); }, onToken: (_delta, fullText) => setStreamingText(fullText) });
      setMessages(await api.listQaMessages(activeId));
      if (currentSession?.title === '新对话') await api.renameQaSession(activeId, question.slice(0, 28));
      setSessions(await api.listQaSessions());
    } catch (error) {
      setError(controller.signal.aborted ? '生成已停止' : `生成失败：${String(error)}`);
      setQuery(question);
      if (activeId) setMessages(await api.listQaMessages(activeId).catch(() => []));
    } finally {
      setStreamingText('');
      setBusy(false);
      abortRef.current = null;
    }
  };
  const updateSpoiler = async (next: boolean) => { setSpoilerFree(next); if (sessionId) { const session = await api.updateQaSessionSpoiler(sessionId, next); setSessions((items) => items.map((item) => item.id === session.id ? session : item)); } };
  const rename = async (session: QaSession) => { if (!renameValue.trim()) return; const updated = await api.renameQaSession(session.id, renameValue.trim()); setSessions((items) => items.map((item) => item.id === updated.id ? updated : item)); setRenameId(null); };

  return <div className="flex h-full min-h-0 w-full min-w-0 bg-[var(--bg-app)]"><aside className="flex w-64 shrink-0 flex-col border-r border-[var(--border-color)] bg-[var(--bg-surface)]"><div className="flex items-center gap-2 border-b border-[var(--border-color)] p-4"><MessageCircle size={18} className="text-[var(--accent)]" /><h1 className="font-semibold text-[var(--fg-primary)]">问答工作台</h1></div><button disabled={busy} onClick={() => void newSession()} className="mx-3 mt-3 inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-3 py-2 text-sm text-white"><Plus size={16} />新建对话</button><div className="mt-3 flex-1 space-y-1 overflow-y-auto p-2">{sessions.map((session) => <div key={session.id} className={`group rounded-lg ${session.id === sessionId ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-app)]'}`}><button disabled={busy} onClick={() => { setError(''); setSessionId(session.id); }} className="w-full px-3 py-2 text-left"><span className="block truncate text-sm text-[var(--fg-primary)]">{session.title}</span><span className="mt-1 flex items-center gap-1 text-[10px] text-[var(--fg-muted)]">{session.kbId ? '知识库' : '全局'}{session.bookHash ? ' · 单书' : ''}{session.spoilerFree ? ' · 防剧透' : ''}</span></button><div className="hidden items-center gap-1 px-3 pb-2 group-hover:flex">{renameId === session.id ? <input autoFocus value={renameValue} onChange={(event) => setRenameValue(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void rename(session); }} onBlur={() => void rename(session)} className="min-w-0 flex-1 rounded border border-[var(--accent)] bg-[var(--bg-surface)] px-1 py-0.5 text-xs" /> : <button onClick={() => { setRenameId(session.id); setRenameValue(session.title); }} className="text-[10px] text-[var(--fg-muted)]">重命名</button>}<button onClick={async () => { if (!busy && await confirmDialog('删除这条对话？')) void api.deleteQaSession(session.id).then(() => { setSessions((items) => items.filter((item) => item.id !== session.id)); if (sessionId === session.id) setSessionId(null); }); }} className="ml-auto text-[var(--danger)]"><Trash2 size={13} /></button></div></div>)}</div></aside><main className="flex min-w-0 flex-1 flex-col"><header className="border-b border-[var(--border-color)] bg-[var(--bg-surface)] p-3"><div className="flex flex-wrap items-center gap-2"><select aria-label="问答知识库" value={selectedKb?.id ?? ''} disabled={busy} onChange={(event) => { setSessionId(null); setMessages([]); setSelectedBookHash(''); setSelectedKb(kbs.find((item) => item.id === event.target.value) ?? null); }} className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-2 py-1.5 text-xs text-[var(--fg-primary)]"><option value="">选择知识库</option>{kbs.map((kb) => <option key={kb.id} value={kb.id}>{kb.name}</option>)}</select><select aria-label="问答书籍" value={selectedBookHash} onChange={(event) => { setSessionId(null); setMessages([]); setSelectedBookHash(event.target.value); }} disabled={!selectedKb || busy} className="max-w-48 rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-2 py-1.5 text-xs text-[var(--fg-primary)]"><option value="">全部书籍</option>{availableBooks.map((book) => <option key={book.hash} value={book.hash}>{book.title}</option>)}</select><select aria-label="问答 LLM 模型" value={llmModelId} onChange={(event) => setLlmModelId(event.target.value)} className="max-w-48 rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-2 py-1.5 text-xs text-[var(--fg-primary)]"><option value="">选择 LLM 模型</option>{llmModels.map((model) => <option key={model.id} value={model.id}>{model.displayName || model.modelName}</option>)}</select>{llmModels.length === 0 && <button onClick={() => setActiveTab('settings')} className="text-xs text-[var(--warning)]">请先配置 LLM →</button>}<label className="ml-auto inline-flex items-center gap-2 text-xs text-[var(--fg-secondary)]"><input type="checkbox" checked={spoilerFree} onChange={(event) => void updateSpoiler(event.target.checked)} className="accent-[var(--accent)]" />防剧透</label><button onClick={() => setSettingsOpen((value) => !value)} title="检索覆盖" className="rounded-lg border border-[var(--border-color)] p-1.5 text-[var(--fg-secondary)]"><Settings2 size={15} /></button></div>{settingsOpen && <div className="mt-3 max-w-md rounded-xl border border-[var(--border-color)] bg-[var(--bg-app)] p-3"><RetrievalSettings compact value={retrievalOverride} onChange={setRetrievalOverride} /></div>}</header><div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto p-5"><div className="mx-auto max-w-3xl space-y-5">{!messages.length && !streamingText && <div className="py-24 text-center"><BookOpen size={38} className="mx-auto text-[var(--accent)]" /><h2 className="mt-4 text-lg font-semibold text-[var(--fg-primary)]">开始一场阅读问答</h2><p className="mt-1 text-sm text-[var(--fg-muted)]">选择知识库后，向你的书籍提问</p></div>}{messages.map((message) => <div key={message.id} className={message.role === 'user' ? 'flex justify-end' : ''}><div className={message.role === 'user' ? 'max-w-[80%] rounded-2xl rounded-br-sm bg-[var(--accent)] px-4 py-3 text-sm leading-6 text-white' : 'max-w-[90%] rounded-2xl rounded-bl-sm border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-3'}>{message.role === 'assistant' ? <><CitationBadges content={message.content} citations={message.citations} />{message.degraded && <span className="mt-2 inline-block rounded bg-amber-100 px-2 py-1 text-[10px] text-amber-800">检索已降级</span>}</> : message.content}</div></div>)}{error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}{busy && <div className="max-w-[90%] rounded-2xl rounded-bl-sm border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-3"><CitationBadges content={streamingText || '正在检索并生成回答…'} citations={streamingCitations} />{streamingDegraded && <span className="text-[10px] text-amber-700">检索已降级</span>}<span className="ml-1 inline-block h-4 w-1 animate-pulse bg-[var(--accent)]" /></div>}</div></div><div className="border-t border-[var(--border-color)] bg-[var(--bg-surface)] p-4"><div className="mx-auto flex max-w-3xl items-end gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-app)] p-2"><textarea value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); } }} disabled={busy} placeholder="输入问题，Enter 发送，Shift+Enter 换行" rows={2} className="min-h-12 flex-1 resize-none bg-transparent px-2 py-1 text-sm text-[var(--fg-primary)] outline-none" />{busy ? <button onClick={() => abortRef.current?.abort()} className="inline-flex items-center gap-1 rounded-lg bg-[var(--danger)] px-3 py-2 text-xs text-white"><Square size={13} />停止生成</button> : <button onClick={() => void send()} disabled={!query.trim() || !llmModelId} className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs text-white disabled:opacity-40"><Send size={14} />发送</button>}</div></div></main></div>;
}
