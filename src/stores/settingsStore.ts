import { create } from 'zustand';
import {
  DEFAULT_READER_SETTINGS,
  type AppSettings,
  type ModelEntry,
  type ModelProvider,
  type ModelRole,
  type ReaderSettings,
} from '@/types';
import * as api from '@/services/tauri';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  uiTheme: 'light',
  providers: [
    {
      id: 'ollama-local',
      name: 'Ollama (本地)',
      type: 'ollama',
      baseUrl: 'http://127.0.0.1:11434',
      apiKey: '',
      enabled: true,
    },
  ],
  models: [],
  reader: { ...DEFAULT_READER_SETTINGS },
};

export interface ResolvedModel {
  model: ModelEntry;
  provider: ModelProvider;
}

function applyUiTheme(theme: 'light' | 'dark'): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
}

interface SettingsState {
  settings: AppSettings;
  loaded: boolean;
  saving: boolean;

  loadSettings: () => Promise<void>;
  saveSettings: (next: AppSettings) => Promise<AppSettings>;
  updateReaderSettings: (patch: Partial<ReaderSettings>) => Promise<void>;
  toggleUiTheme: () => Promise<void>;
  getModelsByRole: (role: ModelRole) => ModelEntry[];
  resolveModel: (modelId?: string | null) => ResolvedModel | null;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULT_APP_SETTINGS,
  loaded: false,
  saving: false,

  loadSettings: async () => {
    if (!api.isTauriRuntime()) {
      applyUiTheme(DEFAULT_APP_SETTINGS.uiTheme);
      set({ loaded: true });
      return;
    }
    try {
      const loaded = await api.getSettings();
      const merged: AppSettings = {
        ...DEFAULT_APP_SETTINGS,
        ...loaded,
        reader: { ...DEFAULT_READER_SETTINGS, ...(loaded.reader ?? {}) },
      };
      applyUiTheme(merged.uiTheme);
      set({ settings: merged, loaded: true });
    } catch {
      applyUiTheme(DEFAULT_APP_SETTINGS.uiTheme);
      set({ loaded: true });
    }
  },

  saveSettings: async (next) => {
    applyUiTheme(next.uiTheme);
    set({ settings: next, saving: true });
    try {
      if (api.isTauriRuntime()) {
        const persisted = await api.saveSettings(next);
        set({ settings: persisted, saving: false });
        return persisted;
      }
      set({ saving: false });
      return next;
    } catch (err) {
      set({ saving: false });
      throw err;
    }
  },

  updateReaderSettings: async (patch) => {
    const current = get().settings;
    const next: AppSettings = {
      ...current,
      reader: { ...current.reader, ...patch },
    };
    await get().saveSettings(next);
  },

  toggleUiTheme: async () => {
    const current = get().settings;
    const uiTheme = current.uiTheme === 'dark' ? 'light' : 'dark';
    await get().saveSettings({ ...current, uiTheme });
  },

  getModelsByRole: (role) => {
    const { models, providers } = get().settings;
    const enabledProviders = new Set(providers.filter((p) => p.enabled).map((p) => p.id));
    return models.filter((m) => m.role === role && enabledProviders.has(m.providerId));
  },

  resolveModel: (modelId) => {
    if (!modelId) return null;
    const { models, providers } = get().settings;
    const model = models.find((m) => m.id === modelId);
    if (!model) return null;
    const provider = providers.find((p) => p.id === model.providerId && p.enabled);
    if (!provider) return null;
    return { model, provider };
  },
}));
