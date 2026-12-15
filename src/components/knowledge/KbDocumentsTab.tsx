import { confirm as confirmDialog } from '@tauri-apps/plugin-dialog';
import { useEffect, useMemo, useState } from 'react';
import { BookPlus, Eye, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { KbDocument, KnowledgeBase } from '@/types';
import { startBackgroundIndexBook } from '@/services/indexer';
import { useKnowledgeStore, makeIndexingJobKey } from '@/stores/knowledgeStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { AddBooksToKbModal } from './AddBooksToKbModal';
import { KbSegmentsDrawer } from './KbSegmentsDrawer';

const EMPTY_DOCUMENTS: KbDocument[] = [];
const statuses = { pending: '待索引', indexing: '索引中', indexed: '已完成', failed: '失败', empty: '无正文' } as const;
interface KbDocumentsTabProps { kb: KnowledgeBase; }
export function KbDocumentsTab({ kb }: KbDocumentsTabProps) {
  const docs = useKnowledgeStore((state) => state.docsByKb[kb.id] ?? EMPTY_DOCUMENTS);
  const jobs = useKnowledgeStore((state) => state.indexingJobs);
  const loadDocs = useKnowledgeStore((state) => state.loadKbDocuments);
  const toggleDoc = useKnowledgeStore((state) => state.toggleKbDocument);
  const removeDoc = useKnowledgeStore((state) => state.deleteKbDocument);
  const cancelJob = useKnowledgeStore((state) => state.cancelIndexingJob);
  const books = useLibraryStore((state) => state.books);
  const [filter, setFilter] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<KbDocument | null>(null);
  useEffect(() => { void loadDocs(kb.id); }, [kb.id, loadDocs]);
  const filtered = useMemo(() => docs.filter((doc) => `${doc.bookTitle} ${doc.bookAuthor}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase())), [docs, filter]);
  const existingHashes = useMemo(() => new Set(docs.map((doc) => doc.bookHash)), [docs]);
  const jobsForKb = Object.values(jobs).filter((job) => job.kbId === kb.id && !['done', 'failed', 'cancelled'].includes(job.stage));
  const reindex = async (doc: KbDocument) => { const book = books.find((item) => item.hash === doc.bookHash); if (book) await startBackgroundIndexBook(kb, book); await loadDocs(kb.id); };

  return <div className="space-y-4"><div className="flex flex-wrap items-center gap-3"><button onClick={() => setAddOpen(true)} className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-3 py-2 text-sm text-white"><BookPlus size={16} />从书库添加书籍</button><label className="relative ml-auto min-w-52 flex-1"><Search size={15} className="absolute left-3 top-2.5 text-[var(--fg-muted)]" /><input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="搜索书名或作者" className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] py-2 pl-9 pr-3 text-sm text-[var(--fg-primary)]" /></label><span className="text-xs text-[var(--fg-muted)]">{docs.length} 本书 · {docs.filter((doc) => doc.status === 'indexed').length} 已完成</span></div>
    {jobsForKb.map((job) => { const book = books.find((item) => item.hash === job.bookHash); const percent = job.totalChunks > 0 ? Math.round(job.embeddedChunks / job.totalChunks * 100) : job.totalSections > 0 ? Math.round(job.currentSection / job.totalSections * 100) : 0; return <div key={makeIndexingJobKey(job.kbId, job.bookHash)} className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-3"><div className="flex justify-between text-sm text-[var(--fg-primary)]"><span>{book?.title ?? '正在索引书籍'} · {job.message || (job.stage === 'parsing' ? `解析章节 ${job.currentSection}/${job.totalSections}` : `向量化 ${job.embeddedChunks}/${job.totalChunks}（缓存命中 ${job.cachedChunks}）`)}</span><button onClick={() => cancelJob(job.kbId, job.bookHash)} className="text-xs text-[var(--danger)]">取消</button></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--bg-surface)]"><div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${percent}%` }} /></div></div>; })}
    <div className="overflow-x-auto rounded-xl border border-[var(--border-color)]"><table className="w-full min-w-[860px] text-left text-sm"><thead className="bg-[var(--bg-app)] text-xs text-[var(--fg-muted)]"><tr>{['书籍', '格式', '状态', '启用', '分段 / 子块 / Tokens', '耗时', '操作'].map((title) => <th key={title} className="px-3 py-3 font-medium">{title}</th>)}</tr></thead><tbody className="divide-y divide-[var(--border-color)]">{filtered.map((doc) => <tr key={doc.id} className="text-[var(--fg-secondary)]"><td className="px-3 py-3"><div className="font-medium text-[var(--fg-primary)]">{doc.bookTitle}</div><div className="text-xs text-[var(--fg-muted)]">{doc.bookAuthor || '未知作者'}</div></td><td className="px-3 py-3"><span className="rounded bg-[var(--bg-subtle)] px-2 py-1 text-xs">{doc.bookFormat}</span></td><td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-xs ${doc.status === 'indexed' ? 'bg-green-100 text-green-700' : doc.status === 'failed' ? 'bg-red-100 text-red-700' : 'bg-[var(--bg-subtle)]'}`}>{statuses[doc.status]}{doc.error && <span title={doc.error}> · !</span>}</span></td><td className="px-3 py-3"><button role="switch" aria-checked={doc.enabled} onClick={() => void toggleDoc(kb.id, doc.id, !doc.enabled)} className={`h-5 w-9 rounded-full p-0.5 transition ${doc.enabled ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'}`}><span className={`block h-4 w-4 rounded-full bg-white transition ${doc.enabled ? 'translate-x-4' : ''}`} /></button></td><td className="px-3 py-3 text-xs">{doc.segmentCount} / {doc.chunkCount} / {doc.tokenCount.toLocaleString()}</td><td className="px-3 py-3 text-xs">{doc.parsingMs ?? 0} / {doc.embeddingMs ?? 0} ms</td><td className="px-3 py-3"><div className="flex gap-1"><button title="查看分段" onClick={() => setSelectedDoc(doc)} className="rounded p-1.5 hover:bg-[var(--bg-subtle)]"><Eye size={15} /></button><button title="重新索引" onClick={() => void reindex(doc)} className="rounded p-1.5 hover:bg-[var(--bg-subtle)]"><RefreshCw size={15} /></button><button title="移除" onClick={async () => { if (await confirmDialog(`从知识库移除《${doc.bookTitle}》？`)) void removeDoc(kb.id, doc.id); }} className="rounded p-1.5 text-[var(--danger)] hover:bg-[var(--bg-subtle)]"><Trash2 size={15} /></button></div></td></tr>)}</tbody></table>{filtered.length === 0 && <p className="py-10 text-center text-sm text-[var(--fg-muted)]">还没有已添加的书籍</p>}</div>
    <AddBooksToKbModal open={addOpen} kb={kb} existingHashes={existingHashes} onClose={() => setAddOpen(false)} onStarted={() => void loadDocs(kb.id)} /><KbSegmentsDrawer document={selectedDoc} onClose={() => setSelectedDoc(null)} />
  </div>;
}
