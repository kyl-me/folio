import { create } from 'zustand';
import type {
  CreateKbInput,
  IndexingProgress,
  KbDocument,
  KnowledgeBase,
  UpdateKbInput,
} from '@/types';
import * as api from '@/services/tauri';

export function makeIndexingJobKey(kbId: string, bookHash: string): string {
  return `${kbId}:${bookHash}`;
}

interface KnowledgeState {
  kbs: KnowledgeBase[];
  docsByKb: Record<string, KbDocument[]>;
  indexingJobs: Record<string, IndexingProgress>;
  loading: boolean;

  loadKbs: () => Promise<void>;
  createKb: (input: CreateKbInput) => Promise<KnowledgeBase>;
  updateKb: (id: string, input: UpdateKbInput) => Promise<KnowledgeBase>;
  deleteKb: (id: string) => Promise<void>;
  loadKbDocuments: (kbId: string) => Promise<KbDocument[]>;
  toggleKbDocument: (kbId: string, docId: string, enabled: boolean) => Promise<KbDocument>;
  deleteKbDocument: (kbId: string, docId: string) => Promise<void>;
  setIndexingProgress: (progress: IndexingProgress) => void;
  clearIndexingProgress: (kbId: string, bookHash: string) => void;
  registerJobController: (kbId: string, bookHash: string, controller: AbortController) => boolean;
  cancelIndexingJob: (kbId: string, bookHash: string) => void;
  unregisterJobController: (kbId: string, bookHash: string) => void;
}

const jobControllers = new Map<string, AbortController>();

export const useKnowledgeStore = create<KnowledgeState>((set) => ({
  kbs: [],
  docsByKb: {},
  indexingJobs: {},
  loading: false,

  loadKbs: async () => {
    if (!api.isTauriRuntime()) return;
    set({ loading: true });
    try {
      const kbs = await api.listKbs();
      set({ kbs, loading: false });
    } catch (err) {
      set({ loading: false });
      throw err;
    }
  },

  createKb: async (input) => {
    const kb = await api.createKb(input);
    set((state) => ({ kbs: [kb, ...state.kbs] }));
    return kb;
  },

  updateKb: async (id, input) => {
    const updated = await api.updateKb(id, input);
    set((state) => ({
      kbs: state.kbs.map((k) => (k.id === id ? updated : k)),
    }));
    return updated;
  },

  deleteKb: async (id) => {
    await api.deleteKb(id);
    set((state) => {
      const nextDocs = { ...state.docsByKb };
      delete nextDocs[id];
      return {
        kbs: state.kbs.filter((k) => k.id !== id),
        docsByKb: nextDocs,
      };
    });
  },

  loadKbDocuments: async (kbId) => {
    if (!api.isTauriRuntime()) return [];
    const docs = await api.listKbDocuments(kbId);
    set((state) => ({ docsByKb: { ...state.docsByKb, [kbId]: docs } }));
    return docs;
  },

  toggleKbDocument: async (kbId, docId, enabled) => {
    const updated = await api.toggleKbDocument(docId, enabled);
    set((state) => ({
      docsByKb: {
        ...state.docsByKb,
        [kbId]: (state.docsByKb[kbId] ?? []).map((d) => (d.id === docId ? updated : d)),
      },
    }));
    return updated;
  },

  deleteKbDocument: async (kbId, docId) => {
    await api.deleteKbDocument(docId);
    const [kbs, docs] = await Promise.all([api.listKbs(), api.listKbDocuments(kbId)]);
    set((state) => ({
      kbs,
      docsByKb: { ...state.docsByKb, [kbId]: docs },
    }));
  },

  setIndexingProgress: (progress) => {
    const key = makeIndexingJobKey(progress.kbId, progress.bookHash);
    set((state) => ({
      indexingJobs: { ...state.indexingJobs, [key]: progress },
    }));
  },

  clearIndexingProgress: (kbId, bookHash) => {
    const key = makeIndexingJobKey(kbId, bookHash);
    set((state) => {
      const next = { ...state.indexingJobs };
      delete next[key];
      return { indexingJobs: next };
    });
  },

  registerJobController: (kbId, bookHash, controller) => {
    const key = makeIndexingJobKey(kbId, bookHash);
    if (jobControllers.has(key)) return false;
    jobControllers.set(key, controller);
    return true;
  },

  cancelIndexingJob: (kbId, bookHash) => {
    const key = makeIndexingJobKey(kbId, bookHash);
    const ctrl = jobControllers.get(key);
    if (ctrl) ctrl.abort();
  },

  unregisterJobController: (kbId, bookHash) => {
    jobControllers.delete(makeIndexingJobKey(kbId, bookHash));
  },
}));
