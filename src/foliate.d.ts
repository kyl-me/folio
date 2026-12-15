declare module '@foliate-js/epubcfi.js' {
  export interface CfiPart {
    index: number;
    id?: string | null;
    offset?: number | null;
    temporal?: number | null;
    spatial?: [number, number] | null;
    text?: [string, string] | null;
    side?: string | null;
  }
  export interface ParsedCfi {
    parent?: CfiPart[][];
    start?: CfiPart[][];
    end?: CfiPart[][];
  }
  export function parse(cfi: string): ParsedCfi | CfiPart[][];
  export function toRange(doc: Document, parts: ParsedCfi | CfiPart[][]): Range | null;
  export function fromRange(range: Range): string;
  export function collapse(cfi: string, toEnd?: boolean): string;
  export function collapse(cfi: ParsedCfi | CfiPart[][], toEnd?: boolean): CfiPart[][];
  export function compare(a: string, b: string): number;
  export function joinIndir(...parts: string[]): string;
}

declare module '@foliate-js/overlayer.js' {
  export type OverlayerDrawFn = (
    rects: DOMRectList | DOMRect[],
    options?: Record<string, unknown>,
  ) => SVGElement;
  export class Overlayer {
    static highlight: OverlayerDrawFn;
    static underline: OverlayerDrawFn;
    static squiggly: OverlayerDrawFn;
    static strikethrough: OverlayerDrawFn;
    static outline: OverlayerDrawFn;
    static copyColor?: (color: string) => string;
    element: SVGElement;
    constructor(doc: Document);
    add(value: string, range: Range | ((doc: Document) => Range), func: OverlayerDrawFn, options?: Record<string, unknown>): void;
    remove(value: string): void;
    hitTest(event: { x: number; y: number }): [string, Range] | [];
    redraw(): void;
  }
}

declare module '@foliate-js/view.js' {
  export interface FoliateSection {
    id?: string;
    href?: string;
    linear?: string;
    size?: number;
    load?: () => Promise<string>;
    unload?: () => void;
    createDocument?: () => Promise<Document>;
  }
  export interface FoliateTocItem {
    label?: string;
    href?: string;
    subitems?: FoliateTocItem[];
  }
  export interface FoliateMetadata {
    title?: string | Record<string, string>;
    author?: string | Array<string | { name?: string | Record<string, string> }> | { name?: string | Record<string, string> };
    description?: string | Record<string, string>;
    language?: string | string[];
    publisher?: string | { name?: string };
  }
  export interface FoliateBook {
    metadata?: FoliateMetadata;
    toc?: FoliateTocItem[];
    sections?: FoliateSection[];
    rendition?: { layout?: string; spread?: string };
    dir?: string;
    getCover?: () => Promise<Blob | null>;
    resolveHref?: (href: string) => { index: number; anchor?: (doc: Document) => Range | Element | null } | null;
    splitTOCHref?: (href: string) => [string, string | null];
    getTOCFragment?: (doc: Document, id: string) => Element | null;
    isExternal?: (uri: string) => boolean;
    destroy?: () => void;
  }
  export interface FoliateSearchEvent {
    cfi?: string;
    excerpt?: { pre?: string; match?: string; post?: string };
    label?: string;
    subitems?: Array<{ cfi: string; excerpt?: { pre?: string; match?: string; post?: string } }>;
    progress?: number;
  }
  export interface FoliateRenderer extends HTMLElement {
    setStyles?: (css: string) => void;
    getContents: () => Array<{ doc: Document; index: number; overlayer?: import('@foliate-js/overlayer.js').Overlayer }>;
    goTo: (target: unknown) => Promise<void>;
    next: (distance?: number) => Promise<void>;
    prev: (distance?: number) => Promise<void>;
    scrollToAnchor?: (anchor: Range | Element, select?: boolean) => void;
    page?: number;
    pages?: number;
    atEnd?: boolean;
    atStart?: boolean;
  }
  export interface FoliateViewElement extends HTMLElement {
    book: FoliateBook;
    renderer: FoliateRenderer;
    lastLocation?: {
      cfi?: string;
      fraction?: number;
      section?: { current: number; total: number };
      location?: { current: number; next?: number; total: number };
      tocItem?: { label?: string; href?: string };
      range?: Range;
    };
    open: (book: File | FoliateBook) => Promise<void>;
    close: () => void;
    init: (opts?: { lastLocation?: string; showTextStart?: boolean }) => Promise<void>;
    goTo: (target: string | number | { fraction: number } | { index: number; anchor?: (doc: Document) => Range | Element | null }) => Promise<unknown>;
    goToFraction: (fraction: number) => Promise<void>;
    next: (distance?: number) => Promise<void>;
    prev: (distance?: number) => Promise<void>;
    goLeft: () => Promise<void>;
    goRight: () => Promise<void>;
    getCFI: (index: number, range: Range) => string;
    resolveCFI: (cfi: string) => { index: number; anchor: (doc: Document) => Range | null } | null;
    addAnnotation: (annotation: { value: string; [key: string]: unknown }, remove?: boolean) => Promise<void>;
    deleteAnnotation: (annotation: { value: string }) => Promise<void>;
    search: (opts: { query: string; index?: number; matchCase?: boolean; matchDiacritics?: boolean; matchWholeWords?: boolean }) => AsyncGenerator<FoliateSearchEvent | 'done'>;
    clearSearch: () => void;
  }
  export function makeBook(file: File): Promise<FoliateBook>;
  export const View: { new (): FoliateViewElement };
}

declare module '@pdfjs/*' {
  const mod: Record<string, unknown>;
  export default mod;
}
