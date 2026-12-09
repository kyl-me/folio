import { useEffect, useRef, useState } from 'react';
import { Database, Loader2, Plus, ScanText } from 'lucide-react';
import type { Book } from '@/types';
import type { ChunkPreviewResult } from '@/services/chunker';
import { previewBookChunking } from '@/services/chunker';
import { startBackgroundIndexBook } from '@/services/indexer';
import { useKnowledgeStore, makeIndexingJobKey } from '@/stores/knowledgeStore';
import { useAppStore } from '@/stores/appStore';
import { formatError } from '@/services/tauri';
import { ModalFrame, primaryButtonClass, secondaryButtonClass } from './BookDetailModal';

export function AddToKbModal({ book, onClose }: { book: Book; onClose: () => void }) {
  const kbs = useKnowledgeStore((s) => s.kbs);
  const jobs = useKnowledgeStore((s) => s.indexingJobs);
  const [selected, setSelected] = useState<string[]>([]);
  const [previews, setPreviews] = useState<Record<string, ChunkPreviewResult>>({});
  const [previewing, setPreviewing] = useState(false);
  const [started, setStarted] = useState(false);
  const [launching, setLaunching] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  useEffect(() => () => controllerRef.current?.abort(), []);
  const selectedKbs = kbs.filter((kb) => selected.includes(kb.id));
  const active = selectedKbs.some((kb) => {
    const job = jobs[makeIndexingJobKey(kb.id, book.hash)];
    return job && ['parsing', 'chunking', 'embedding', 'writing'].includes(job.stage);
  });
  async function preview() {
    setPreviewing(true);
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const results: Record<string, ChunkPreviewResult> = {};
      for (const kb of selectedKbs) results[kb.id] = await previewBookChunking(book, { chunkSize: kb.chunkSize, chunkOverlap: kb.chunkOverlap, parentChunkSize: kb.parentChunkSize, parentMode: kb.parentMode }, controller.signal);
      if (!controller.signal.aborted) setPreviews(results);
    } catch (err) { if (!controller.signal.aborted) useAppStore.getState().pushToast({ kind: 'error', title: '分块预览失败', detail: formatError(err) }); }
    finally { setPreviewing(false); controllerRef.current = null; }
  }
  async function start() {
    setStarted(true);
    setLaunching(true);
    try {
      await Promise.all(selectedKbs.map(async (kb) => {
        try { await startBackgroundIndexBook(kb, book); }
        catch (err) { useAppStore.getState().pushToast({ kind: 'error', title: `${kb.name} 入库失败`, detail: formatError(err) }); }
      }));
    } finally { setLaunching(false); }
  }
  function cancel() {
    for (const kb of selectedKbs) useKnowledgeStore.getState().cancelIndexingJob(kb.id, book.hash);
  }
  return <ModalFrame title="加入知识库" onClose={onClose}>
    <div className="mb-5 flex items-center gap-3"><div className="rounded-xl bg-[var(--accent-soft)] p-3 text-[var(--accent)]"><Database size={22} /></div><div className="min-w-0"><p className="truncate text-sm font-medium">{book.title}</p><p className="mt-1 text-xs text-[var(--fg-muted)]">选择知识库后可预览分块，再生成向量索引。</p></div></div>
    {kbs.length === 0 ? <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-7 text-center"><p className="mb-4 text-sm text-[var(--fg-secondary)]">创建知识库并选择 Embedding 模型后，即可导入书籍。</p><button className={primaryButtonClass} onClick={() => { useAppStore.getState().setActiveTab('knowledge'); onClose(); }}><Plus size={16} />创建知识库</button></div> : <>
      <div className="max-h-85 space-y-2 overflow-y-auto">
        {kbs.map((kb) => {
          const checked = selected.includes(kb.id);
          const job = jobs[makeIndexingJobKey(kb.id, book.hash)];
          const running = job && ['parsing', 'chunking', 'embedding', 'writing'].includes(job.stage);
          const progress = job?.stage === 'done' ? 100 : job?.stage === 'writing' ? 95 : job?.stage === 'embedding' ? 30 + (job.totalChunks ? job.embeddedChunks / job.totalChunks : 0) * 60 : job?.totalSections ? 5 + job.currentSection / job.totalSections * 25 : 3;
          const result = previews[kb.id];
          return <div key={kb.id} className={`rounded-xl border p-4 ${checked ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border-color)]'}`}>
            <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" checked={checked} disabled={launching || active || previewing} onChange={(e) => setSelected((value) => e.target.checked ? [...value, kb.id] : value.filter((id) => id !== kb.id))} className="mt-0.5 accent-[var(--accent)]" /><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{kb.name}</span><span className="mt-1 block text-xs text-[var(--fg-muted)]">{kb.docCount} 本书 · {kb.chunkSize} tokens / 分块 · {kb.embeddingDim} 维</span></span></label>
            {checked && result && <p className="mt-3 pl-6 text-xs text-[var(--fg-secondary)]">{result.sectionCount} 章节 · {result.segmentCount} 段落 · {result.chunkCount} 分块 · 约 {result.estimatedTokens.toLocaleString()} tokens</p>}
            {job && <div className="mt-3 pl-6"><div className="flex items-center justify-between gap-2 text-xs"><span className={job.stage === 'failed' ? 'text-[var(--danger)]' : 'text-[var(--fg-secondary)]'}>{job.message}</span>{running && <button onClick={() => useKnowledgeStore.getState().cancelIndexingJob(kb.id, book.hash)} className="text-[var(--danger)]">取消</button>}</div><progress max={100} value={progress} aria-label={`${kb.name} 入库进度`} className="mt-2 h-1.5 w-full accent-[var(--accent)]" />{job.totalChunks > 0 && <p className="mt-1 text-[10px] text-[var(--fg-muted)]">{job.embeddedChunks} / {job.totalChunks} 分块 · 缓存命中 {job.cachedChunks}</p>}</div>}
          </div>;
        })}
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-color)] pt-4">
        <button disabled={selected.length === 0 || previewing || launching || active} onClick={() => { void preview(); }} className={secondaryButtonClass}>{previewing ? <Loader2 size={15} className="animate-spin" /> : <ScanText size={15} />}预览分块</button>
        {active && <button onClick={cancel} className={secondaryButtonClass}>取消入库</button>}
        <button disabled={selected.length === 0 || previewing || launching || active} onClick={() => { void start(); }} className={primaryButtonClass}>{(launching || active) && <Loader2 size={15} className="animate-spin" />}{launching || active ? '正在入库' : started ? '重新入库' : '开始入库'}</button>
      </div>
      {(active || launching) && <p className="mt-3 text-xs text-[var(--fg-muted)]">关闭窗口后任务会继续，可在知识库查看进度。</p>}
    </>}
  </ModalFrame>;
}
