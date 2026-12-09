import { describe, expect, it } from 'vitest';
import { estimateSectionSize, openFoliateBook } from '@/services/bookLoader';
import { chunkSectionDom } from '@/services/chunker';

const fileOf = (name: string, content: string) => new File([new TextEncoder().encode(content)], name);
const sectionText = async (book: Awaited<ReturnType<typeof openFoliateBook>>, index: number) => {
  const doc = await book.sections![index]!.createDocument!();
  return doc.body.textContent?.replace(/\s+/g, ' ').trim() ?? '';
};

describe('HTML / Markdown books', () => {
  it('splits Markdown into chapters with a preface, sub-headings and front matter metadata', async () => {
    const markdown = [
      '---', 'title: 测试手册', 'author: "张三"', '---',
      '# 总标题', '', '导言段落。', '',
      '## 第一章', '', '第一章正文 **加粗**。', '', '### 小节 A', '', '内容 A', '',
      '## 第二章', '', '| 列 | 值 |', '| --- | --- |', '| a | 1 |', '', '<script>alert(1)</script>', '<p onclick="x()">点击</p>',
    ].join('\n');
    const book = await openFoliateBook(fileOf('manual.md', markdown), 'MD');
    expect(book.metadata?.title).toBe('测试手册');
    expect(book.metadata?.author).toBe('张三');
    expect(book.sections).toHaveLength(3);
    expect(book.toc?.map((item) => item.label)).toEqual(['总标题', '第一章', '第二章']);
    expect(book.toc?.[1]?.subitems?.map((item) => item.label)).toEqual(['小节 A']);

    expect(await sectionText(book, 0)).toBe('总标题 导言段落。');
    expect(await sectionText(book, 1)).toContain('第一章正文 加粗');
    expect(await sectionText(book, 1)).not.toContain('第二章');
    const last = await book.sections![2]!.createDocument!();
    expect(last.querySelector('table')).not.toBeNull();
    expect(last.querySelector('script')).toBeNull();
    expect(last.querySelector('[onclick]')).toBeNull();

    const subHref = book.toc![1]!.subitems![0]!.href!;
    expect(book.resolveHref?.(subHref)?.index).toBe(1);
    // In-document links carry only the fragment; Markdown headings get GitHub-style slugs.
    expect(subHref).toBe('chapter-1.xhtml#小节-a');
    expect(book.resolveHref?.('#小节-a')?.index).toBe(1);
    expect(book.resolveHref?.(`#${encodeURIComponent('第二章')}`)?.index).toBe(2);
  });

  it('splits HTML at sibling headings inside a wrapper and keeps the page title', async () => {
    const html = `<!doctype html><html lang="zh"><head><title>网页书</title><meta name="author" content="李四"><style>p{color:red}</style><script>bad()</script></head>
      <body><nav>导航</nav><article><h1>第一部分</h1><p>甲</p><h1>第二部分</h1><p>乙</p><a href="javascript:alert(1)">链接</a></article><footer>页脚</footer></body></html>`;
    const book = await openFoliateBook(fileOf('page.html', html), 'HTML');
    expect(book.metadata?.title).toBe('网页书');
    expect(book.metadata?.author).toBe('李四');
    expect(book.toc?.map((item) => item.label)).toEqual(['网页书', '第一部分', '第二部分']);
    expect(await sectionText(book, 0)).toBe('导航');
    expect(await sectionText(book, 1)).toBe('第一部分甲');
    expect(await sectionText(book, 2)).toBe('第二部分乙链接页脚');
    const doc = await book.sections![2]!.createDocument!();
    expect(doc.querySelector('a')?.hasAttribute('href')).toBe(false);
    expect(Array.from(doc.querySelectorAll('style'), (style) => style.textContent).join('')).toContain('color:red');
    expect(doc.documentElement.getAttribute('lang')).toBe('zh');
  });

  it('produces CFI-anchored knowledge-base chunks for Markdown sections', async () => {
    const book = await openFoliateBook(fileOf('kb.md', '# 甲\n\n第一段内容。\n\n# 乙\n\n第二段内容，用于检索。\n\n第三段内容。'), 'MD');
    const doc = await book.sections![1]!.createDocument!();
    const result = chunkSectionDom({ doc, sectionIndex: 1, chapterTitle: '乙', bookHash: 'h', startPositionIndex: 0, options: { chunkSize: 40, chunkOverlap: 0, parentChunkSize: 200, parentMode: 'paragraph' } });
    expect(result.chunks.map((chunk) => chunk.content).join('')).toContain('第二段内容，用于检索。');
    expect(result.droppedCfiCount).toBe(0);
    expect(result.chunks[0]!.startCfi).toMatch(/^epubcfi\(\/6\/4!\/4/);
  });

  it('ignores embedded image data when estimating section size for progress', () => {
    const image = `data:image/png;base64,${'A'.repeat(5000)}`;
    expect(estimateSectionSize(`<p>正文</p><img src="${image}">`)).toBe('<p>正文</p><img src="data:">'.length);
  });

  it('keeps a document without repeated headings as a single section', async () => {
    const book = await openFoliateBook(fileOf('note.markdown', '# 唯一标题\n\n正文\n\n## 小节\n\n更多'), undefined);
    expect(book.sections).toHaveLength(1);
    expect(book.metadata?.title).toBe('唯一标题');
    expect(book.toc?.[0]?.subitems?.map((item) => item.label)).toEqual(['小节']);
  });
});
