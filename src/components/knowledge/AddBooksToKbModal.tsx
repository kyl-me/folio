import { useMemo, useState } from 'react';
import { BookOpen, Check, X } from 'lucide-react';
import type { Book, KnowledgeBase } from '@/types';
import { previewBookChunking, type ChunkPreviewResult } from '@/services/chunker';
import { startBackgroundIndexBook } from '@/services/indexer';
import { useLibraryStore } from '@/stores/libraryStore';

interface AddBooksToKbModalProps { open: boolean; kb: KnowledgeBase; existingHashes: Set<string>; onClose: () => void; onStarted: () => void; }
export function AddBooksToKbModal({ open, kb, existingHashes, onClose, onStarted }: AddBooksToKbModalProps) {
  const books = useLibraryStore((state) => state.books);
  const [selected, setSelected] = useState<string[]>([]);
  const [previews, setPreviews] = useState<Record<string, ChunkPreviewResult>>({});
  const [busy, setBusy] = useState(false);
  const available = useMemo(() => books.filter((book) => !existingHashes.has(book.hash)), [books, existingHashes]);
  if (!open) return null;
  const toggle = (hash: string) => setSelected((items) => items.includes(hash) ? items.filter((item) => item !== hash) : [...items, hash]);
  const preview = async () => {
    const next = { ...previews };
    for (const hash of selected) {
      const book = books.find((item) => item.hash === hash);
      if (!book) continue;
      next[hash] = await previewBookChunking(book, { chunkSize: kb.chunkSize, chunkOverlap: kb.chunkOverlap, parentChunkSize: kb.parentChunkSize, parentMode: kb.parentMode });
      setPreviews({ ...next });
    }
  };
  const start = async () => {
    setBusy(true);
    const tasks = selected.flatMap((hash) => { const book = books.find((item) => item.hash === hash); return book ? [startBackgroundIndexBook(kb, book)] : []; });
    setSelected([]);
    setBusy(false);
    onClose();
    await Promise.allSettled(tasks);
    onStarted();
  };
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-6"><div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-2xl"><div className="flex items-center justify-between border-b border-[var(--border-color)] px-5 py-4"><div><h2 className="font-semibold text-[var(--fg-primary)]">从书库添加书籍</h2><p className="text-xs text-[var(--fg-muted)]">选择书籍后可先预估分块数量</p></div><button onClick={onClose} className="rounded-lg p-2 text-[var(--fg-muted)]"><X size={18} /></button></div><div className="space-y-2 p-5">{available.map((book) => <label key={book.hash} className="flex cursor-pointer items-center gap-3 rounded-xl border border-[var(--border-color)] p-3 hover:bg-[var(--bg-app)]"><input type="checkbox" checked={selected.includes(book.hash)} onChange={() => toggle(book.hash)} className="accent-[var(--accent)]" /><BookOpen size={17} className="text-[var(--accent)]" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-[var(--fg-primary)]">{book.title}</p><p className="truncate text-xs text-[var(--fg-muted)]">{book.author} · {book.format}</p></div>{previews[book.hash] && <span className="text-right text-[11px] text-[var(--fg-muted)]">{previews[book.hash].sectionCount} 章 · {previews[book.hash].segmentCount} 段 · {previews[book.hash].chunkCount} 子块 · {previews[book.hash].estimatedTokens} tokens</span>}</label>)}{available.length === 0 && <p className="py-8 text-center text-sm text-[var(--fg-muted)]">书库中没有可添加的书籍</p>}</div><div className="flex justify-between border-t border-[var(--border-color)] px-5 py-4"><button onClick={() => void preview()} disabled={!selected.length || busy} className="rounded-lg border border-[var(--border-color)] px-3 py-2 text-sm text-[var(--fg-secondary)]">预估分块与 Token</button><div className="flex gap-2"><button onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-[var(--fg-secondary)]">取消</button><button onClick={() => void start()} disabled={!selected.length || busy} className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-2 text-sm text-white disabled:opacity-50">{busy && <Check size={15} />}{busy ? '入库中…' : `开始入库（${selected.length}）`}</button></div></div></div></div>;
}
