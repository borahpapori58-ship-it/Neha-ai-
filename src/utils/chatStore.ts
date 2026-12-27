export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  modelUsed?: string;
  attachmentName?: string;
  attachmentKind?: 'image' | 'video' | 'document' | 'audio';
  attachmentDataUrl?: string;
  error?: boolean;
  streaming?: boolean;
}

export interface ChatThread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  modelSelection: string; // 'gemini_online' | 'auto' | 'multi_local' | modelId
  messages: ChatMessageItem[];
}

export interface ChatSettings {
  defaultProvider: 'gemini_online' | 'auto' | 'local_offline' | 'multi_local';
  defaultLanguage: string;
  autoSpeakReplies: boolean;
  streamResponses: boolean;
  saveHistoryLocally: boolean;
}

const THREADS_KEY = 'neha_chat_threads_v1';
const SETTINGS_KEY = 'neha_chat_settings_v1';

export const DEFAULT_CHAT_SETTINGS: ChatSettings = {
  defaultProvider: 'auto',
  defaultLanguage: 'auto',
  autoSpeakReplies: false,
  streamResponses: true,
  saveHistoryLocally: true,
};

export function createNewThread(modelSelection = 'auto'): ChatThread {
  const now = Date.now();
  return {
    id: `chat_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title: 'New Chat',
    createdAt: now,
    updatedAt: now,
    modelSelection,
    messages: [],
  };
}

export function loadChatThreads(): ChatThread[] {
  try {
    const raw = localStorage.getItem(THREADS_KEY);
    if (!raw) return [createNewThread()];
    const parsed = JSON.parse(raw) as ChatThread[];
    if (!Array.isArray(parsed) || parsed.length === 0) return [createNewThread()];
    return parsed.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [createNewThread()];
  }
}

export function saveChatThreads(threads: ChatThread[]): void {
  try {
    // Strip large attachment data URLs if over quota while keeping text metadata
    const sanitized = threads.slice(0, 60).map((t) => ({
      ...t,
      messages: t.messages.map((m) => ({
        ...m,
        streaming: false,
        attachmentDataUrl:
          m.attachmentDataUrl && m.attachmentDataUrl.length < 250000
            ? m.attachmentDataUrl
            : undefined,
      })),
    }));
    localStorage.setItem(THREADS_KEY, JSON.stringify(sanitized));
  } catch {
    try {
      const textOnly = threads.slice(0, 40).map((t) => ({
        ...t,
        messages: t.messages.map((m) => ({ ...m, streaming: false, attachmentDataUrl: undefined })),
      }));
      localStorage.setItem(THREADS_KEY, JSON.stringify(textOnly));
    } catch {
      // ignore
    }
  }
}

export function loadChatSettings(): ChatSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_CHAT_SETTINGS;
    return { ...DEFAULT_CHAT_SETTINGS, ...(JSON.parse(raw) as Partial<ChatSettings>) };
  } catch {
    return DEFAULT_CHAT_SETTINGS;
  }
}

export function saveChatSettings(settings: ChatSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function deriveThreadTitle(firstMessage: string): string {
  const clean = firstMessage.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New Chat';
  return clean.length > 42 ? `${clean.slice(0, 42)}…` : clean;
}

export function exportThreadsAsJson(threads: ChatThread[]): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      app: 'NEHA AI Chat',
      threads,
    },
    null,
    2
  );
}
