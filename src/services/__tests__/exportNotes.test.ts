import { describe, expect, it } from 'vitest';
import type { Book, BookAnnotation } from '@/types';
import { formatAnnotationsMarkdown } from '@/services/exportNotes';

const book: Book = { hash: 'hash', title: '书名', author: '作者', format: 'EPUB', fileName: 'book.epub', fileSize: 1, hasCover: false, tags: [], status: 'reading', progress: 0, addedAt: 1, updatedAt: 1 };
const notes: BookAnnotation[] = [
  { id: 'b', bookHash: 'hash', type: 'bookmark', cfi: '', text: '', note: '稍后重读', color: 'yellow', chapterTitle: '第二章', sectionIndex: 2, createdAt: 4, updatedAt: 4 },
  { id: 'h', bookHash: 'hash', type: 'highlight', cfi: '', text: '重要句子\n第二行', note: '重点', color: 'green', chapterTitle: '第一章', sectionIndex: 1, createdAt: 2, updatedAt: 2 },
  { id: 'u', bookHash: 'hash', type: 'underline', cfi: '', text: '划线文本', note: '', color: 'blue', chapterTitle: '第一章', sectionIndex: 1, createdAt: 3, updatedAt: 3 },
];

describe('formatAnnotationsMarkdown', () => {
  it('groups in reading order and distinguishes bookmarks from quoted annotations', () => {
    const markdown = formatAnnotationsMarkdown(book, notes);
    expect(markdown.indexOf('## 第一章')).toBeLessThan(markdown.indexOf('## 第二章'));
    expect(markdown).toContain('### 高亮\n> 重要句子\n> 第二行\n\n重点');
    expect(markdown).toContain('### 下划线\n> 划线文本');
    expect(markdown).toContain('### 书签');
    expect(markdown).not.toContain('> 稍后重读');
  });
});
