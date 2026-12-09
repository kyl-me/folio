import {
  makeBook,
  type FoliateBook,
  type FoliateMetadata,
  type FoliateSection,
  type FoliateTocItem,
} from '@foliate-js/view.js';
import { marked } from 'marked';
import type { BookFormat, BookMetadataPatch } from '@/types';

const CHAPTER_HEADING_RE =
  /^\s*(?:第[零一二三四五六七八九十百千万两〇0-9]+[章节回卷部篇集][^\n]{0,48}|(?:Chapter|CHAPTER|Part|PART)\s+[0-9IVXLC]+[^\n]{0,60}|(?:序章|楔子|前言|后记|尾声|番外|引子|结语)[^\n]{0,30})\s*$/;

const VIRTUAL_CHAPTER_MAX_CHARS = 15000;

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function decodeTextBuffer(bytes: Uint8Array): string {
  // Strip UTF-8 BOM if present
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  // Try strict UTF-8 first
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Fall back to GB18030 for legacy Chinese TXT books
    try {
      return new TextDecoder('gb18030').decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Generic in-memory book made of pre-rendered sections                */
/* ------------------------------------------------------------------ */

interface MemorySection {
  /** Full document source for the section. */
  source: string;
  /** MIME type used both for the iframe blob and for DOMParser, so CFIs match. */
  type: 'application/xhtml+xml' | 'text/html';
}

interface MemoryBookInit {
  sections: MemorySection[];
  toc: FoliateTocItem[];
  metadata: FoliateMetadata;
  /** Element id → section index, used to resolve in-document `#anchor` links. */
  anchors?: Map<string, number>;
}

const sectionHref = (index: number) => `chapter-${index}.xhtml`;

/**
 * foliate-js derives reading progress from section sizes. Embedded images (base64 data URLs)
 * would make a section look far longer than its rendered text, so they count as a short token.
 */
export const estimateSectionSize = (source: string) => source.replace(/data:[^"')\s]+/g, 'data:').length;

function makeMemoryBook({ sections: items, toc, metadata, anchors }: MemoryBookInit): FoliateBook {
  const blobUrls = new Map<number, string>();
  const sections: FoliateSection[] = items.map((item, idx) => {
    const href = sectionHref(idx);
    return {
      id: href,
      href,
      linear: 'yes',
      size: estimateSectionSize(item.source),
      load: async () => {
        const existing = blobUrls.get(idx);
        if (existing) return existing;
        const url = URL.createObjectURL(new Blob([item.source], { type: `${item.type};charset=utf-8` }));
        blobUrls.set(idx, url);
        return url;
      },
      unload: () => {
        const url = blobUrls.get(idx);
        if (url) {
          URL.revokeObjectURL(url);
          blobUrls.delete(idx);
        }
      },
      createDocument: async () => new DOMParser().parseFromString(item.source, item.type),
    };
  });

  const anchorFor = (fragment: string | null) =>
    fragment ? (doc: Document) => doc.getElementById(decodeURIComponent(fragment)) : undefined;

  return {
    metadata,
    toc,
    sections,
    dir: 'ltr',
    resolveHref: (href: string) => {
      const hashIndex = href.indexOf('#');
      const base = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
      const fragment = hashIndex >= 0 ? href.slice(hashIndex + 1) : null;
      let index = base ? sections.findIndex((s) => s.href === base) : -1;
      if (index < 0 && fragment) index = anchors?.get(decodeURIComponent(fragment)) ?? -1;
      if (index < 0) return null;
      const anchor = anchorFor(fragment);
      return anchor ? { index, anchor } : { index };
    },
    splitTOCHref: (href: string) => {
      const [base, frag] = href.split('#');
      return [base, frag ?? null];
    },
    getTOCFragment: (doc: Document, id: string) => doc.getElementById(id),
    isExternal: (uri: string) => /^(?:https?:|mailto:|tel:)/i.test(uri),
    destroy: () => {
      for (const url of blobUrls.values()) URL.revokeObjectURL(url);
      blobUrls.clear();
    },
  };
}

/* ------------------------------------------------------------------ */
/* TXT                                                                 */
/* ------------------------------------------------------------------ */

interface TxtChapter {
  title: string;
  paragraphs: string[];
}

function splitTxtIntoChapters(rawText: string, fallbackTitle: string): TxtChapter[] {
  const normalized = rawText.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const chapters: TxtChapter[] = [];
  let current: TxtChapter = { title: fallbackTitle, paragraphs: [] };
  let foundHeadings = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (CHAPTER_HEADING_RE.test(trimmed)) {
      foundHeadings++;
      if (current.paragraphs.length > 0) {
        chapters.push(current);
      }
      current = { title: trimmed, paragraphs: [] };
    } else {
      current.paragraphs.push(trimmed);
    }
  }
  if (current.paragraphs.length > 0 || chapters.length === 0) {
    chapters.push(current);
  }

  // If no explicit chapter headings were found and book is long, split by character budget
  if (foundHeadings === 0 && chapters.length === 1) {
    const allParas = chapters[0].paragraphs;
    const totalChars = allParas.reduce((acc, p) => acc + p.length, 0);
    if (totalChars > VIRTUAL_CHAPTER_MAX_CHARS) {
      const sliced: TxtChapter[] = [];
      let buf: string[] = [];
      let count = 0;
      for (const p of allParas) {
        if (count + p.length > VIRTUAL_CHAPTER_MAX_CHARS && buf.length > 0) {
          sliced.push({ title: `第 ${sliced.length + 1} 部分`, paragraphs: buf });
          buf = [];
          count = 0;
        }
        buf.push(p);
        count += p.length;
      }
      if (buf.length > 0) {
        sliced.push({ title: `第 ${sliced.length + 1} 部分`, paragraphs: buf });
      }
      return sliced;
    }
  }

  return chapters;
}

function buildChapterXhtml(chapter: TxtChapter): string {
  const bodyParas = chapter.paragraphs.map((p) => `<p>${escapeXml(p)}</p>`).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>${escapeXml(chapter.title)}</title></head>
<body>
<h1>${escapeXml(chapter.title)}</h1>
${bodyParas}
</body>
</html>`;
}

export async function makeTxtBook(file: File): Promise<FoliateBook> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const text = decodeTextBuffer(buf);
  const baseTitle = file.name.replace(/\.[^.]+$/, '') || '未命名文档';
  const chapters = splitTxtIntoChapters(text, baseTitle);
  return makeMemoryBook({
    sections: chapters.map((chapter) => ({ source: buildChapterXhtml(chapter), type: 'application/xhtml+xml' })),
    toc: chapters.map((chapter, idx) => ({ label: chapter.title, href: sectionHref(idx) })),
    metadata: { title: baseTitle },
  });
}

/* ------------------------------------------------------------------ */
/* HTML / Markdown                                                     */
/* ------------------------------------------------------------------ */

const MARKDOWN_STYLES = `
body { line-height: 1.75; }
pre { white-space: pre-wrap; word-break: break-word; padding: 0.8em 1em; border-radius: 6px; background: rgba(127,127,127,0.12); font-size: 0.88em; }
code { font-family: ui-monospace, SFMono-Regular, Consolas, "Courier New", monospace; font-size: 0.92em; }
:not(pre) > code { padding: 0.1em 0.35em; border-radius: 4px; background: rgba(127,127,127,0.14); }
blockquote { margin: 1em 0; padding: 0.1em 1em; border-left: 3px solid rgba(127,127,127,0.45); opacity: 0.88; }
table { border-collapse: collapse; margin: 1em 0; max-width: 100%; }
th, td { border: 1px solid rgba(127,127,127,0.4); padding: 0.35em 0.65em; }
hr { border: none; border-top: 1px solid rgba(127,127,127,0.35); margin: 1.6em 0; }
ul.contains-task-list { list-style: none; padding-left: 1.2em; }
`;
const BASE_STYLES = 'img, svg, video { max-width: 100%; height: auto; }';

const DANGEROUS_SELECTOR = 'script, iframe, frame, frameset, object, embed, applet, base, link, meta[http-equiv], form';
const URL_ATTRIBUTES = new Set(['href', 'src', 'xlink:href', 'action', 'formaction', 'srcset', 'poster']);

/** Removes active content. Book sections run in an iframe that shares the app origin. */
export function sanitizeHtmlDocument(doc: Document): void {
  for (const element of Array.from(doc.querySelectorAll(DANGEROUS_SELECTOR))) element.remove();
  for (const element of Array.from(doc.querySelectorAll('*'))) {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith('on')) element.removeAttribute(attribute.name);
      else if (URL_ATTRIBUTES.has(name) && /^\s*(?:javascript|vbscript):/i.test(attribute.value)) element.removeAttribute(attribute.name);
    }
  }
}

const headingText = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim();

interface FrontMatter { title?: string; author?: string; description?: string; language?: string }

function stripFrontMatter(markdown: string): { body: string; meta: FrontMatter } {
  const match = markdown.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/);
  if (!match) return { body: markdown, meta: {} };
  const meta: FrontMatter = {};
  for (const line of match[1]!.split(/\r?\n/)) {
    const pair = line.match(/^(title|author|description|lang|language)\s*:\s*(.+)$/i);
    if (!pair) continue;
    const value = pair[2]!.trim().replace(/^["']|["']$/g, '');
    const key = pair[1]!.toLowerCase();
    if (key === 'title') meta.title = value;
    else if (key === 'author') meta.author = value;
    else if (key === 'description') meta.description = value;
    else meta.language = value;
  }
  return { body: markdown.slice(match[0].length), meta };
}

/** Index path from `root` to `target`, used to locate the same node in a deep clone. */
function childPath(root: Element, target: Element): number[] {
  const path: number[] = [];
  let node: Element | null = target;
  while (node && node !== root) {
    const parent: Element | null = node.parentElement;
    if (!parent) break;
    path.unshift(Array.prototype.indexOf.call(parent.children, node));
    node = parent;
  }
  return path;
}
function followPath(root: Element, path: number[]): Element | null {
  let node: Element | null = root;
  for (const index of path) node = node?.children[index] ?? null;
  return node;
}

interface HtmlChapter { title: string; bodyHtml: string; subitems: FoliateTocItem[]; ids: string[] }

/** Splits a document into chapters at the most frequent top-level heading. */
function splitHtmlIntoChapters(doc: Document, fallbackTitle: string): HtmlChapter[] {
  const body = doc.body;
  let counter = 0;
  for (const heading of Array.from(body.querySelectorAll('h1, h2, h3, h4'))) {
    if (!heading.id) heading.id = `folio-h-${++counter}`;
  }
  const collect = (root: Element, level: number | null): Pick<HtmlChapter, 'subitems' | 'ids'> => ({
    ids: Array.from(root.querySelectorAll('[id]'), (element) => element.id),
    subitems: level ? Array.from(root.querySelectorAll(`h${level}`)).map((heading) => ({ label: headingText(heading) || '未命名小节', href: `#${heading.id}` })) : [],
  });

  // Pick the shallowest heading level that occurs at least twice and whose headings are siblings.
  let headings: Element[] = [];
  let level = 0;
  for (const candidate of [1, 2, 3]) {
    const found = Array.from(body.querySelectorAll(`h${candidate}`));
    if (found.length >= 2 && found.every((item) => item.parentElement === found[0]!.parentElement)) { headings = found; level = candidate; break; }
    if (found.length >= 2) break; // headings at this level exist but are nested unevenly; keep a single section
  }
  if (!headings.length) {
    const firstHeading = body.querySelector('h1, h2, h3');
    const subLevel = firstHeading ? Number(firstHeading.tagName[1]) + 1 : null;
    return [{ title: fallbackTitle, bodyHtml: body.outerHTML, ...collect(body, subLevel && subLevel <= 4 ? subLevel : null) }];
  }

  const container = headings[0]!.parentElement!;
  const containerPath = childPath(body, container);
  const children = Array.from(container.children);
  const parts = headings.map((heading, index) => ({ start: children.indexOf(heading), title: headingText(heading) || `第 ${index + 1} 节` }));
  // Content before the first split heading (document title, abstract…) becomes its own preface
  // section when it holds real text; otherwise it simply stays with the first chapter.
  const preface = children.slice(0, parts[0]!.start);
  let outsideBefore = '';
  for (let node: Element | null = container; node && node !== body; node = node.parentElement) {
    for (let sibling = node.previousSibling; sibling; sibling = sibling.previousSibling) outsideBefore += sibling.textContent ?? '';
  }
  if (preface.some((child) => child.textContent?.trim()) || outsideBefore.trim()) {
    const prefaceHeading = preface.find((child) => /^H[1-6]$/.test(child.tagName));
    parts.unshift({ start: 0, title: (prefaceHeading && headingText(prefaceHeading)) || fallbackTitle });
  } else parts[0]!.start = 0;
  const chapters: HtmlChapter[] = [];
  for (let i = 0; i < parts.length; i++) {
    const clone = body.cloneNode(true) as HTMLElement;
    const parent = followPath(clone, containerPath);
    if (!parent) continue;
    const from = parts[i]!.start;
    const to = i + 1 < parts.length ? parts[i + 1]!.start : children.length;
    // Keep element children in [from, to) plus the text nodes that follow them; loose text before
    // the first kept element belongs to the previous section (except for the first section).
    let elementIndex = -1;
    for (const node of Array.from(parent.childNodes)) {
      if (node.nodeType === Node.ELEMENT_NODE) elementIndex++;
      const position = node.nodeType === Node.ELEMENT_NODE ? elementIndex : elementIndex + 0.5;
      if ((from > 0 && position < from) || position >= to) node.remove();
    }
    // Content outside the container belongs to the first (before) or last (after) section.
    for (let cursor: Element | null = parent; cursor && cursor !== clone; cursor = cursor.parentElement) {
      if (i > 0) while (cursor.previousSibling) cursor.previousSibling.remove();
      if (i < parts.length - 1) while (cursor.nextSibling) cursor.nextSibling.remove();
    }
    chapters.push({ title: parts[i]!.title, bodyHtml: clone.outerHTML, ...collect(clone, level < 4 ? level + 1 : null) });
  }
  return chapters;
}

function buildHtmlSection(title: string, headHtml: string, bodyHtml: string, lang?: string): string {
  return `<!DOCTYPE html>
<html${lang ? ` lang="${escapeXml(lang)}"` : ''}>
<head><meta charset="utf-8" /><title>${escapeXml(title)}</title>${headHtml}</head>
${bodyHtml}
</html>`;
}

function makeHtmlDocumentBook(doc: Document, options: { fileTitle: string; extraStyles?: string; meta?: FrontMatter }): FoliateBook {
  sanitizeHtmlDocument(doc);
  const metaContent = (name: string) => doc.querySelector(`meta[name="${name}" i]`)?.getAttribute('content')?.trim() || undefined;
  const firstH1 = doc.body.querySelector('h1');
  const title = options.meta?.title || doc.title.trim() || (firstH1 ? headingText(firstH1) : '') || options.fileTitle;
  const author = options.meta?.author || metaContent('author');
  const description = options.meta?.description || metaContent('description');
  const language = options.meta?.language || doc.documentElement.getAttribute('lang') || undefined;
  const styles = Array.from(doc.querySelectorAll('style'), (style) => style.outerHTML).join('');
  for (const style of Array.from(doc.body.querySelectorAll('style'))) style.remove();
  const headHtml = `<style>${BASE_STYLES}${options.extraStyles ?? ''}</style>${styles}`;

  const chapters = splitHtmlIntoChapters(doc, title);
  const anchors = new Map<string, number>();
  chapters.forEach((chapter, index) => { for (const id of chapter.ids) if (!anchors.has(id)) anchors.set(id, index); });
  return makeMemoryBook({
    sections: chapters.map((chapter) => ({ source: buildHtmlSection(chapter.title, headHtml, chapter.bodyHtml, language), type: 'text/html' })),
    toc: chapters.map((chapter, index) => ({
      label: chapter.title,
      href: sectionHref(index),
      subitems: chapter.subitems.length ? chapter.subitems.map((item) => ({ ...item, href: `${sectionHref(index)}${item.href}` })) : undefined,
    })),
    metadata: { title, ...(author ? { author } : {}), ...(description ? { description } : {}), ...(language ? { language } : {}) },
    anchors,
  });
}

const fileTitleOf = (file: File) => file.name.replace(/\.[^.]+$/, '') || '未命名文档';

export async function makeHtmlBook(file: File): Promise<FoliateBook> {
  const text = decodeTextBuffer(new Uint8Array(await file.arrayBuffer()));
  const doc = new DOMParser().parseFromString(text, 'text/html');
  return makeHtmlDocumentBook(doc, { fileTitle: fileTitleOf(file) });
}

export function renderMarkdown(markdown: string): string {
  return marked.parse(markdown, { gfm: true, breaks: false, async: false }) as string;
}

/** GitHub-compatible heading slugs, so `[link](#标题-文字)` style anchors resolve. */
export function assignHeadingSlugs(root: ParentNode): void {
  const used = new Set(Array.from(root.querySelectorAll('[id]'), (element) => element.id));
  for (const heading of Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6'))) {
    if (heading.id) continue;
    const base = (heading.textContent ?? '').trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
    if (!base) continue;
    let slug = base;
    for (let n = 1; used.has(slug); n++) slug = `${base}-${n}`;
    used.add(slug);
    heading.id = slug;
  }
}

export async function makeMarkdownBook(file: File): Promise<FoliateBook> {
  const text = decodeTextBuffer(new Uint8Array(await file.arrayBuffer()));
  const { body, meta } = stripFrontMatter(text.replace(/\r\n?/g, '\n'));
  const doc = new DOMParser().parseFromString(`<!DOCTYPE html><html><head></head><body>${renderMarkdown(body)}</body></html>`, 'text/html');
  assignHeadingSlugs(doc.body);
  return makeHtmlDocumentBook(doc, { fileTitle: fileTitleOf(file), extraStyles: MARKDOWN_STYLES, meta });
}

/* ------------------------------------------------------------------ */

const extensionOf = (name: string) => name.toLowerCase().match(/\.([^.]+)$/)?.[1] ?? '';

export async function openFoliateBook(file: File, format?: BookFormat): Promise<FoliateBook> {
  const extension = extensionOf(file.name);
  if (format === 'TXT' || (!format && extension === 'txt')) return makeTxtBook(file);
  if (format === 'MD' || (!format && ['md', 'markdown'].includes(extension))) return makeMarkdownBook(file);
  if (format === 'HTML' || (!format && ['html', 'htm', 'xhtml'].includes(extension))) return makeHtmlBook(file);
  return makeBook(file);
}

function pickLocalizedString(val: string | Record<string, string> | undefined): string | undefined {
  if (!val) return undefined;
  if (typeof val === 'string') return val.trim() || undefined;
  const preferred = val['zh-CN'] ?? val['zh'] ?? val['en'] ?? Object.values(val)[0];
  return typeof preferred === 'string' ? preferred.trim() || undefined : undefined;
}

export function extractMetadataPatch(meta?: FoliateMetadata): BookMetadataPatch {
  if (!meta) return {};
  const patch: BookMetadataPatch = {};
  const title = pickLocalizedString(meta.title);
  if (title) patch.title = title;

  if (meta.author) {
    const rawAuthors = Array.isArray(meta.author) ? meta.author : [meta.author];
    const names = rawAuthors
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        return pickLocalizedString(item?.name);
      })
      .filter((s): s is string => Boolean(s));
    if (names.length > 0) patch.author = names.join(', ');
  }

  const description = pickLocalizedString(meta.description);
  if (description) patch.description = description;

  if (meta.language) {
    const lang = Array.isArray(meta.language) ? meta.language[0] : meta.language;
    if (lang?.trim()) patch.language = lang.trim();
  }

  if (meta.publisher) {
    const pub = typeof meta.publisher === 'string' ? meta.publisher : meta.publisher.name;
    if (pub?.trim()) patch.publisher = pub.trim();
  }

  return patch;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === 'string') resolve(reader.result);
    else reject(new Error('Failed to encode blob as data URL'));
  };
  reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
  reader.readAsDataURL(blob);
  return promise;
}
