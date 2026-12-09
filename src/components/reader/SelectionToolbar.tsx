import { useEffect, useState } from 'react';
import { BookmarkPlus, Check, Copy, Highlighter, MessageCircleQuestion, Pencil, Waves } from 'lucide-react';
import type { AnnotationColor } from '@/types';
import { ANNOTATION_COLORS } from './ReaderThemes';

export interface SelectionToolbarProps {
  rect: { left: number; top: number; right: number; bottom: number };
  text: string;
  onAnnotate: (type: 'highlight' | 'underline' | 'squiggly', color: AnnotationColor, note?: string) => void;
  onClose: () => void;
  onAskAi: () => void;
}

export function SelectionToolbar({ rect, text, onAnnotate, onClose, onAskAi }: SelectionToolbarProps) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const toolbarWidth = Math.min(420, window.innerWidth - 16);
  const left = Math.max(8, Math.min(window.innerWidth - toolbarWidth - 8, (rect.left + rect.right) / 2 - toolbarWidth / 2));
  const top = Math.max(8, Math.min(window.innerHeight - 52, rect.top < 72 ? rect.bottom + 10 : rect.top - 60));

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    const outside = (event: MouseEvent) => { if (!(event.target instanceof Element) || !event.target.closest('[data-selection-toolbar]')) onClose(); };
    document.addEventListener('keydown', keydown);
    document.addEventListener('mousedown', outside);
    return () => { document.removeEventListener('keydown', keydown); document.removeEventListener('mousedown', outside); };
  }, [onClose]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch { setCopied(false); }
  };
  const buttonClass = 'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]';

  return <div data-selection-toolbar role="toolbar" aria-label="选中文字操作" className="fixed z-[80] flex max-w-[calc(100vw-1rem)] flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 text-[var(--fg-primary)] shadow-lg" style={{ left, top, width: 'max-content', maxWidth: toolbarWidth }} onMouseDown={(event) => { if (event.target instanceof Element && event.target.closest('input, textarea, select')) return; event.preventDefault(); }}>
    {(Object.entries(ANNOTATION_COLORS) as [AnnotationColor, (typeof ANNOTATION_COLORS)[AnnotationColor]][]).map(([color, data]) => <button key={color} type="button" title={`高亮：${data.label}`} aria-label={`高亮：${data.label}`} onClick={() => onAnnotate('highlight', color)} className="size-6 rounded-full border-2 ring-offset-2 ring-offset-[var(--bg-surface)] transition-transform hover:scale-110" style={{ borderColor: data.light.stroke, backgroundColor: data.light.fill }} />)}
    <span className="mx-0.5 h-6 w-px bg-[var(--border-color)]" />
    <button type="button" title="下划线" className={buttonClass} onClick={() => onAnnotate('underline', 'yellow')}><Pencil size={15} />下划线</button>
    <button type="button" title="波浪线" className={buttonClass} onClick={() => onAnnotate('squiggly', 'yellow')}><Waves size={15} />波浪线</button>
    <button type="button" title="添加笔记" aria-expanded={noteOpen} className={buttonClass} onClick={() => setNoteOpen((value) => !value)}><BookmarkPlus size={15} />笔记</button>
    <button type="button" title="复制文字" className={buttonClass} onClick={() => void copy()}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? '已复制' : '复制'}</button>
    <button type="button" className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[var(--accent-hover)]" onClick={onAskAi}><MessageCircleQuestion size={15} />问 AI</button>
    {noteOpen && <form className="flex basis-full gap-2 border-t border-[var(--border-color)] pt-2" onSubmit={(event) => { event.preventDefault(); onAnnotate('highlight', 'yellow', note); }}><input autoFocus value={note} onChange={(event) => setNote(event.target.value)} placeholder="写下笔记…" aria-label="笔记内容" className="min-w-0 flex-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2 text-sm text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]" /><button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"><Highlighter size={14} />保存</button></form>}
  </div>;
}
