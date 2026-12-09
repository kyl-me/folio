import type { Book, BookAnnotation } from '@/types';
import { exportTextFile, isTauriRuntime, pickSaveMarkdownPath } from '@/services/tauri';

export function formatAnnotationsMarkdown(book: Book, annotations: BookAnnotation[]): string {
  const sorted = [...annotations].sort((a, b) => (a.sectionIndex ?? Number.MAX_SAFE_INTEGER) - (b.sectionIndex ?? Number.MAX_SAFE_INTEGER) || a.createdAt - b.createdAt);
  const title = book.title.replace(/[\r\n]+/g, ' ').trim();
  const lines = [`# ${title}`, '', `作者：${book.author || '未知'}`, ''];
  let chapter: string | undefined;
  for (const annotation of sorted) {
    const heading = annotation.chapterTitle?.trim() || '未分类';
    if (heading !== chapter) { lines.push(`## ${heading}`, ''); chapter = heading; }
    const kind = annotation.type === 'bookmark' ? '书签' : annotation.type === 'highlight' ? '高亮' : annotation.type === 'underline' ? '下划线' : '波浪线';
    lines.push(`### ${kind}`);
    if (annotation.type !== 'bookmark' && annotation.text.trim()) lines.push(...annotation.text.trim().split(/\r?\n/).map((line) => `> ${line}`));
    if (annotation.note.trim()) lines.push('', annotation.note.trim());
    lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

export async function exportBookAnnotationsMarkdown(book: Book, annotations: BookAnnotation[]): Promise<string | null> {
  const markdown = formatAnnotationsMarkdown(book, annotations);
  const filename = `${book.title.replace(/[\\/:*?"<>|]/g, '_') || '书籍'}-笔记.md`;
  if (isTauriRuntime()) {
    const path = await pickSaveMarkdownPath(filename);
    if (!path) return null;
    await exportTextFile(path, markdown);
    return path;
  }
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; anchor.click();
  URL.revokeObjectURL(url);
  return filename;
}
