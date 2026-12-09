import { create } from 'zustand';
import type { Book, BookMetadataPatch, ImportBookResult } from '@/types';
import * as api from '@/services/tauri';

interface LibraryState {
  books: Book[];
  coverUrls: Record<string, string | null>;
  loading: boolean;
  importing: boolean;

  loadBooks: () => Promise<void>;
  ensureCoverLoaded: (hash: string) => Promise<string | null>;
  importFromPaths: (paths: string[]) => Promise<ImportBookResult[]>;
  updateBook: (hash: string, patch: BookMetadataPatch) => Promise<Book>;
  saveCover: (hash: string, dataUrl: string) => Promise<Book>;
  removeBook: (hash: string) => Promise<void>;
  markOpened: (hash: string) => Promise<void>;
  patchLocalProgress: (hash: string, progress: number, lastChapter?: string, lastLocation?: string) => void;
}

const pendingCovers = new Set<string>();

export const useLibraryStore = create<LibraryState>((set, get) => ({
  books: [],
  coverUrls: {},
  loading: false,
  importing: false,

  loadBooks: async () => {
    if (!api.isTauriRuntime()) return;
    set({ loading: true });
    try {
      const books = await api.listBooks();
      set({ books, loading: false });
    } catch (err) {
      set({ loading: false });
      throw err;
    }
  },

  ensureCoverLoaded: async (hash) => {
    const existing = get().coverUrls;
    if (hash in existing) return existing[hash];
    if (pendingCovers.has(hash) || !api.isTauriRuntime()) return null;
    pendingCovers.add(hash);
    try {
      const url = await api.readCoverDataUrl(hash);
      set((state) => ({ coverUrls: { ...state.coverUrls, [hash]: url } }));
      return url;
    } finally {
      pendingCovers.delete(hash);
    }
  },

  importFromPaths: async (paths) => {
    if (paths.length === 0) return [];
    set({ importing: true });
    try {
      const results = await api.importBooks(paths);
      const books = await api.listBooks();
      set({ books, importing: false });
      return results;
    } catch (err) {
      set({ importing: false });
      throw err;
    }
  },

  updateBook: async (hash, patch) => {
    const updated = await api.updateBookMetadata(hash, patch);
    set((state) => ({
      books: state.books.map((b) => (b.hash === hash ? updated : b)),
    }));
    return updated;
  },

  saveCover: async (hash, dataUrl) => {
    const updated = await api.saveBookCover(hash, dataUrl);
    const freshCover = await api.readCoverDataUrl(hash).catch(() => dataUrl);
    set((state) => ({
      books: state.books.map((b) => (b.hash === hash ? updated : b)),
      coverUrls: { ...state.coverUrls, [hash]: freshCover },
    }));
    return updated;
  },

  removeBook: async (hash) => {
    await api.deleteBook(hash);
    set((state) => {
      const nextCovers = { ...state.coverUrls };
      delete nextCovers[hash];
      return {
        books: state.books.filter((b) => b.hash !== hash),
        coverUrls: nextCovers,
      };
    });
  },

  markOpened: async (hash) => {
    if (!api.isTauriRuntime()) return;
    const updated = await api.markBookOpened(hash);
    set((state) => ({
      books: state.books.map((b) => (b.hash === hash ? updated : b)),
    }));
  },

  patchLocalProgress: (hash, progress, lastChapter, lastLocation) => {
    set((state) => ({
      books: state.books.map((b) => {
        if (b.hash !== hash) return b;
        const status =
          progress >= 0.99 ? 'finished' : progress > 0 && b.status === 'unread' ? 'reading' : b.status;
        return {
          ...b,
          progress,
          status,
          lastChapter: lastChapter ?? b.lastChapter,
          lastLocation: lastLocation ?? b.lastLocation,
        };
      }),
    }));
  },
}));
