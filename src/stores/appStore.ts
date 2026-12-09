import { create } from 'zustand';
import type { CitationJumpTarget } from '@/types';

export type NavTab = 'library' | 'reader' | 'knowledge' | 'qa' | 'settings';

export type ReaderSidePanel = 'none' | 'toc' | 'annotations' | 'search' | 'ai';

export interface ToastMessage {
  id: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  title: string;
  detail?: string;
}

interface AppState {
  activeTab: NavTab;
  openBookHashes: string[];
  activeBookHash: string | null;
  selectedKbId: string | null;
  activeQaSessionId: string | null;
  pendingCitationJump: CitationJumpTarget | null;
  readerSidePanel: ReaderSidePanel;
  readerAiQuote: { bookHash: string; text: string; cfi: string; nonce: number } | null;
  toasts: ToastMessage[];

  setActiveTab: (tab: NavTab) => void;
  openBook: (hash: string) => void;
  closeBookTab: (hash: string) => void;
  setActiveBookHash: (hash: string | null) => void;
  setSelectedKbId: (kbId: string | null) => void;
  openKb: (kbId: string) => void;
  openQaWithKb: (kbId: string | null) => void;
  setActiveQaSessionId: (sessionId: string | null) => void;
  setReaderSidePanel: (panel: ReaderSidePanel) => void;
  toggleReaderSidePanel: (panel: Exclude<ReaderSidePanel, 'none'>) => void;
  jumpToCitation: (target: Omit<CitationJumpTarget, 'nonce'>) => void;
  clearCitationJump: () => void;
  askAiAboutSelection: (bookHash: string, text: string, cfi: string) => void;
  clearReaderAiQuote: () => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

let toastSeq = 0;
let jumpNonce = 0;

export const useAppStore = create<AppState>((set) => ({
  activeTab: 'library',
  openBookHashes: [],
  activeBookHash: null,
  selectedKbId: null,
  activeQaSessionId: null,
  pendingCitationJump: null,
  readerSidePanel: 'none',
  readerAiQuote: null,
  toasts: [],

  setActiveTab: (activeTab) => set({ activeTab }),

  openBook: (hash) =>
    set((state) => ({
      openBookHashes: state.openBookHashes.includes(hash)
        ? state.openBookHashes
        : [...state.openBookHashes, hash],
      activeBookHash: hash,
      activeTab: 'reader',
    })),

  closeBookTab: (hash) =>
    set((state) => {
      const next = state.openBookHashes.filter((h) => h !== hash);
      let nextActive = state.activeBookHash;
      if (state.activeBookHash === hash) {
        nextActive = next.length > 0 ? next[next.length - 1] : null;
      }
      return {
        openBookHashes: next,
        activeBookHash: nextActive,
      };
    }),

  setActiveBookHash: (activeBookHash) => set({ activeBookHash }),
  setSelectedKbId: (selectedKbId) => set({ selectedKbId }),

  openKb: (kbId) => set({ selectedKbId: kbId, activeTab: 'knowledge' }),

  openQaWithKb: (kbId) =>
    set({ selectedKbId: kbId, activeQaSessionId: null, activeTab: 'qa' }),

  setActiveQaSessionId: (activeQaSessionId) => set({ activeQaSessionId }),
  setReaderSidePanel: (readerSidePanel) => set({ readerSidePanel }),

  toggleReaderSidePanel: (panel) =>
    set((state) => ({
      readerSidePanel: state.readerSidePanel === panel ? 'none' : panel,
    })),

  jumpToCitation: (target) =>
    set((state) => ({
      openBookHashes: state.openBookHashes.includes(target.bookHash)
        ? state.openBookHashes
        : [...state.openBookHashes, target.bookHash],
      activeBookHash: target.bookHash,
      activeTab: 'reader',
      pendingCitationJump: { ...target, nonce: ++jumpNonce },
    })),

  clearCitationJump: () => set({ pendingCitationJump: null }),

  askAiAboutSelection: (bookHash, text, cfi) =>
    set({
      readerSidePanel: 'ai',
      readerAiQuote: { bookHash, text, cfi, nonce: ++jumpNonce },
    }),

  clearReaderAiQuote: () => set({ readerAiQuote: null }),

  pushToast: (toast) => {
    const id = `toast-${++toastSeq}`;
    set((state) => ({ toasts: [...state.toasts.slice(-4), { ...toast, id }] }));
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    }, 4500);
  },

  dismissToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));
