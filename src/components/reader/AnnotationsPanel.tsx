import { useMemo, useState } from 'react';
import { BookMarked, Download, Highlighter, Trash2 } from 'lucide-react';
import type { AnnotationType, Book, BookAnnotation } from '@/types';
import { useAppStore } from '@/stores/appStore';
import { exportBookAnnotationsMarkdown } from '@/services/exportNotes';
import { ANNOTATION_COLORS } from './ReaderThemes';

const FILTERS: Array<{ type: AnnotationType | 'all'; label: string }> = [
  { type: 'all', label: '全部' }, { type: 'highlight', label: '高亮' }, { type: 'underline', label: '下划线' }, { type: 'squiggly', label: '波浪线' }, { type: 'bookmark', label: '书签' },
];

export function AnnotationsPanel({ book, annotations, onNavigate, onUpdate, onDelete }: { book: Book; annotations: BookAnnotation[]; onNavigate: (cfi: string) => void; onUpdate: (ann: BookAnnotation) => Promise<void>; onDelete: (ann: BookAnnotation) => void }) {
  const [filter, setFilter] = useState<AnnotationType | 'all'>('all');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [exporting, setExporting] = useState(false);
  const visible = useMemo(() => annotations.filter((item) => filter === 'all' || item.type === filter).sort((a, b) => b.updatedAt - a.updatedAt), [annotations, filter]);
  const exportNotes = async () => {
    setExporting(true);
    try {
      const snapshot = annotations.map((item) => ({ ...item, note: drafts[item.id] ?? item.note }));
      const savedPath = await exportBookAnnotationsMarkdown(book, snapshot);
      if (!savedPath) return;
      useAppStore.getState().pushToast({ kind: 'success', title: '笔记已导出' });
    } catch (error) {
      useAppStore.getState().pushToast({ kind: 'error', title: '导出失败', detail: error instanceof Error ? error.message : String(error) });
    } finally { setExporting(false); }
  };
  const saveDraft = async (item: BookAnnotation) => {
    const note = drafts[item.id];
    if (note === undefined || note === item.note) return;
    try {
      await onUpdate({ ...item, note, updatedAt: Date.now() });
      setDrafts((current) => {
        if (current[item.id] !== note) return current;
        const next = { ...current };
        delete next[item.id];
        return next;
      });
    } catch (error) {
      useAppStore.getState().pushToast({ kind: 'error', title: '保存笔记失败', detail: String(error) });
    }
  };
  const counts = (type: AnnotationType | 'all') => type === 'all' ? annotations.length : annotations.filter((item) => item.type === type).length;
  const pillClass = (active: boolean) => `inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${active ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-elevated)]'}`;

  return <section className="flex h-full min-h-0 flex-col bg-[var(--bg-surface)] text-[var(--fg-primary)]"><div className="space-y-3 border-b border-[var(--border-color)] p-3"><div className="flex flex-wrap gap-1">{FILTERS.map((item) => <button key={item.type} type="button" aria-pressed={filter === item.type} onClick={() => setFilter(item.type)} className={pillClass(filter === item.type)}>{item.label}<span className="rounded-full bg-black/5 px-1.5 py-0.5 text-[10px] tabular-nums">{counts(item.type)}</span></button>)}</div><button type="button" className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-color)] px-3 py-2 text-xs font-medium text-[var(--fg-secondary)] hover:bg-[var(--bg-elevated)] disabled:opacity-50" title="导出 Markdown" onClick={() => void exportNotes()} disabled={exporting}><Download size={14} />导出 Markdown</button></div><div className="min-h-0 flex-1 overflow-y-auto">{visible.length ? visible.map((item) => <article key={item.id} className="border-b border-[var(--border-color)] p-3"><button type="button" onClick={() => onNavigate(item.cfi)} className="flex w-full gap-2 text-left"><span className="mt-0.5 text-[var(--accent)]">{item.type === 'bookmark' ? <BookMarked size={16} /> : <Highlighter size={16} color={ANNOTATION_COLORS[item.color].light.stroke} />}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs text-[var(--fg-muted)]">{item.chapterTitle ?? item.type}</span><span className="mt-1 block text-sm leading-relaxed text-[var(--fg-primary)]">{item.text || (item.type === 'bookmark' ? '书签' : '')}</span></span></button><textarea aria-label="注释" placeholder="添加注释" value={drafts[item.id] ?? item.note} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: event.target.value }))} onBlur={() => void saveDraft(item)} className="mt-2 min-h-16 w-full resize-y rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2 text-sm text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)] focus:border-[var(--accent)]" /><button type="button" title="删除" aria-label="删除注释" onClick={() => onDelete(item)} className="mt-1 inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-[var(--danger)] hover:bg-[var(--bg-elevated)]"><Trash2 size={14} />删除</button></article>) : <div className="grid h-full place-content-center justify-items-center gap-2 p-6 text-center text-sm text-[var(--fg-muted)]"><Highlighter size={24} /><p>没有{filter === 'all' ? '批注' : FILTERS.find((item) => item.type === filter)?.label}</p></div>}</div></section>;
}
