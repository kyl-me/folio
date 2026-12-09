import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { X, ExternalLink, Loader2 } from 'lucide-react';
import type { Book, KbDocument, ReadingStatus } from '@/types';
import { useAppStore } from '@/stores/appStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useKnowledgeStore } from '@/stores/knowledgeStore';
import { listBookKbs, formatError } from '@/services/tauri';

export const fieldClass = 'w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2 text-sm text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]';
export const secondaryButtonClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--border-color)] px-3 py-2 text-sm hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-50';
export const primaryButtonClass = 'inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50';

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function ModalFrame({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => { dialog?.close(); }; }, []);
  return <dialog ref={ref} aria-label={title} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }} className={`fixed inset-0 m-auto max-h-[88vh] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-0 text-[var(--fg-primary)] shadow-2xl backdrop:bg-black/45 ${wide ? 'w-200' : 'w-150'}`}>
    <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--border-color)] bg-[var(--bg-surface)] px-6 py-4"><h2 className="text-base font-semibold">{title}</h2><button onClick={onClose} title="关闭" aria-label="关闭对话框" className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"><X size={19} /></button></div>
    <div className="p-6">{children}</div>
  </dialog>;
}

export function BookDetailModal({ book, onClose }: { book: Book; onClose: () => void }) {
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author);
  const [publisher, setPublisher] = useState(book.publisher ?? '');
  const [language, setLanguage] = useState(book.language ?? '');
  const [description, setDescription] = useState(book.description ?? '');
  const [status, setStatus] = useState<ReadingStatus>(book.status);
  const [tags, setTags] = useState(book.tags.join(', '));
  const [documents, setDocuments] = useState<KbDocument[]>([]);
  const [kbError, setKbError] = useState('');
  const [kbLoading, setKbLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const kbs = useKnowledgeStore((s) => s.kbs);
  useEffect(() => {
    let active = true;
    void listBookKbs(book.hash).then((docs) => { if (active) setDocuments(docs); }).catch((err: unknown) => { if (active) setKbError(formatError(err)); }).finally(() => { if (active) setKbLoading(false); });
    return () => { active = false; };
  }, [book.hash]);
  async function save() {
    setSaving(true);
    try {
      await useLibraryStore.getState().updateBook(book.hash, { title: title.trim(), author: author.trim(), publisher: publisher.trim(), language: language.trim(), description, status, tags: [...new Set(tags.split(/[,，\n]+/).map((tag) => tag.trim()).filter(Boolean))] });
      useAppStore.getState().pushToast({ kind: 'success', title: '书籍信息已保存' });
      onClose();
    } catch (err) { useAppStore.getState().pushToast({ kind: 'error', title: '保存失败', detail: formatError(err) }); }
    finally { setSaving(false); }
  }
  return <ModalFrame title="书籍信息" onClose={onClose}>
    <form onSubmit={(event) => { event.preventDefault(); void save(); }} className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <label className="col-span-2 space-y-1.5 text-xs text-[var(--fg-secondary)]"><span>书名</span><input required value={title} onChange={(e) => setTitle(e.target.value)} className={fieldClass} /></label>
        <label className="space-y-1.5 text-xs text-[var(--fg-secondary)]"><span>作者</span><input value={author} onChange={(e) => setAuthor(e.target.value)} className={fieldClass} /></label>
        <label className="space-y-1.5 text-xs text-[var(--fg-secondary)]"><span>出版社</span><input value={publisher} onChange={(e) => setPublisher(e.target.value)} className={fieldClass} /></label>
        <label className="space-y-1.5 text-xs text-[var(--fg-secondary)]"><span>语言</span><input value={language} onChange={(e) => setLanguage(e.target.value)} className={fieldClass} /></label>
        <label className="space-y-1.5 text-xs text-[var(--fg-secondary)]"><span>阅读状态</span><select value={status} onChange={(e) => setStatus(e.target.value as ReadingStatus)} className={fieldClass}><option value="unread">未读</option><option value="reading">在读</option><option value="finished">已读</option></select></label>
      </div>
      <label className="block space-y-1.5 text-xs text-[var(--fg-secondary)]"><span>标签 · 逗号或换行分隔</span><textarea rows={2} value={tags} onChange={(e) => setTags(e.target.value)} className={fieldClass} /></label>
      <label className="block space-y-1.5 text-xs text-[var(--fg-secondary)]"><span>简介</span><textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} className={fieldClass} /></label>
      <dl className="grid grid-cols-[4rem_1fr] gap-2 rounded-lg bg-[var(--bg-app)] p-3 text-xs"><dt className="text-[var(--fg-muted)]">文件</dt><dd className="break-all">{book.fileName}</dd><dt className="text-[var(--fg-muted)]">格式 / 大小</dt><dd>{book.format} · {formatFileSize(book.fileSize)}</dd><dt className="text-[var(--fg-muted)]">SHA-256</dt><dd className="break-all font-mono text-[10px]">{book.hash}</dd></dl>
      <section><h3 className="mb-2 text-xs font-medium">所在知识库</h3>{kbLoading ? <p className="text-xs text-[var(--fg-muted)]">加载中…</p> : kbError ? <p className="text-xs text-[var(--danger)]">{kbError}</p> : documents.length === 0 ? <p className="text-xs text-[var(--fg-muted)]">尚未加入知识库</p> : <div className="flex flex-wrap gap-2">{documents.map((doc) => <button key={doc.id} type="button" onClick={() => { useAppStore.getState().openKb(doc.kbId); onClose(); }} className={secondaryButtonClass}>{kbs.find((kb) => kb.id === doc.kbId)?.name ?? doc.kbId}<span className="text-xs text-[var(--fg-muted)]">{doc.status === 'indexed' ? `${doc.chunkCount} 分块` : doc.status === 'failed' ? '入库失败' : doc.status === 'indexing' ? '入库中' : '待处理'}</span><ExternalLink size={13} /></button>)}</div>}</section>
      <div className="flex justify-end gap-2 border-t border-[var(--border-color)] pt-4"><button type="button" onClick={onClose} className={secondaryButtonClass}>取消</button><button type="submit" disabled={saving || !title.trim()} className={primaryButtonClass}>{saving && <Loader2 size={16} className="animate-spin" />}保存修改</button></div>
    </form>
  </ModalFrame>;
}
