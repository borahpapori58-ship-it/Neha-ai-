import {
  LOCAL_LLM_CATALOG,
  LOCAL_MODEL_CATEGORIES,
  type LocalModelCategoryId,
  type LocalModelSpec,
  type LocalModelState,
} from '../data/localLlmCatalog';

const STATE_KEY = 'neha_local_llm_states_v1';
const CUSTOM_KEY = 'neha_local_llm_custom_v1';
const SETTINGS_KEY = 'neha_local_llm_settings_v1';

export interface LocalModelRuntimeRecord {
  modelId: string;
  state: LocalModelState;
  downloadedBytes: number;
  totalBytes: number;
  speedBps: number;
  etaSeconds: number | null;
  errorMessage?: string;
  sha256Verified?: boolean;
  installedAt?: number;
  localPath?: string;
  active: boolean;
  priority: number; // 1 = highest
  loadTimeMs?: number;
  lastUsedAt?: number;
  estimatedRamMb: number;
}

export interface LocalLlmSettings {
  executionMode: 'sequential' | 'parallel_compare';
  autoUnloadLowRam: boolean;
  wifiOnlyDownloads: boolean;
  maxActiveModels: number;
  defaultContextLength: number;
  preferredRuntime: 'auto' | 'llama.cpp' | 'offline_specialist';
}

export const DEFAULT_LOCAL_LLM_SETTINGS: LocalLlmSettings = {
  executionMode: 'sequential',
  autoUnloadLowRam: true,
  wifiOnlyDownloads: false,
  maxActiveModels: 3,
  defaultContextLength: 2048,
  preferredRuntime: 'auto',
};

export interface DeviceCapabilityInfo {
  totalRamMb: number;
  availRamMb: number;
  availStorageMb: number;
  cpuCores: number;
  platformLabel: string;
  llamaNativeAvailable: boolean;
  whisperNativeAvailable: boolean;
  gpuHint: string;
}

export function getBuiltInCategoryProfiles(): LocalModelSpec[] {
  const profiles: LocalModelSpec[] = [];
  for (const cat of LOCAL_MODEL_CATEGORIES) {
    const shortName = cat.name.replace(/ Models$/i, '');
    profiles.push(
      {
        id: `builtin_${cat.id}_fast`,
        categoryId: cat.id,
        name: `NEHA ${shortName} — Fast`,
        version: 'built-in',
        developer: 'NEHA Built-In Offline Brain',
        repoId: 'built-in/offline-brain',
        filename: 'built-in-fast',
        downloadUrl: '',
        sizeBytes: 0,
        sizeLabel: '0 MB (Built-in)',
        parameterCount: 'Instant',
        quantization: 'Rule+KB',
        format: 'BIN',
        supportedLanguages:
          cat.id === 'hindi'
            ? ['Hindi', 'Hinglish']
            : cat.id === 'assamese'
            ? ['Assamese (অসমীয়া)', 'English']
            : cat.id === 'bengali'
            ? ['Bengali (বাংলা)', 'English']
            : ['English', 'Hindi', 'Hinglish', 'Multilingual'],
        capabilities: [`Instant ${shortName}`, 'Zero Download', '100% Offline'],
        minRamMb: 0,
        recommendedRamMb: 0,
        requiredStorageMb: 0,
        inferenceEngine: 'Built-in Offline Engine',
        license: 'Built-In Free',
        isBuiltIn: true,
      },
      {
        id: `builtin_${cat.id}_deep`,
        categoryId: cat.id,
        name: `NEHA ${shortName} — Detailed`,
        version: 'built-in',
        developer: 'NEHA Built-In Offline Brain',
        repoId: 'built-in/offline-brain',
        filename: 'built-in-detailed',
        downloadUrl: '',
        sizeBytes: 0,
        sizeLabel: '0 MB (Built-in)',
        parameterCount: 'Structured',
        quantization: 'Rule+KB',
        format: 'BIN',
        supportedLanguages:
          cat.id === 'hindi'
            ? ['Hindi', 'Hinglish']
            : cat.id === 'assamese'
            ? ['Assamese (অসমীয়া)', 'English']
            : cat.id === 'bengali'
            ? ['Bengali (বাংলা)', 'English']
            : ['English', 'Hindi', 'Hinglish', 'Multilingual'],
        capabilities: [`Step-by-step ${shortName}`, 'Zero Download', '100% Offline'],
        minRamMb: 0,
        recommendedRamMb: 0,
        requiredStorageMb: 0,
        inferenceEngine: 'Built-in Offline Engine',
        license: 'Built-In Free',
        isBuiltIn: true,
      }
    );
  }
  return profiles;
}

export function detectCompatibility(
  spec: LocalModelSpec,
  caps: DeviceCapabilityInfo
): { status: 'compatible' | 'limited' | 'incompatible'; reason: string } {
  if (spec.isBuiltIn) {
    return {
      status: 'compatible',
      reason: 'Built-in zero-download specialist profile — ready to USE immediately offline (not a GGUF weight file).',
    };
  }
  if (spec.inferenceEngine === 'Vosk Offline STT') {
    return {
      status: 'compatible',
      reason: 'Real official free Alpha Cephei Vosk zip model — downloads in real time for offline speech recognition.',
    };
  }
  if (caps.totalRamMb > 0 && caps.totalRamMb < spec.minRamMb) {
    return {
      status: 'incompatible',
      reason: `Needs ~${(spec.minRamMb / 1024).toFixed(1)} GB RAM; device reports ${(caps.totalRamMb / 1024).toFixed(1)} GB.`,
    };
  }
  if (caps.availStorageMb > 0 && caps.availStorageMb < spec.requiredStorageMb) {
    return {
      status: 'incompatible',
      reason: `Needs ${spec.requiredStorageMb} MB free storage; only ${Math.round(caps.availStorageMb)} MB free.`,
    };
  }
  if (spec.inferenceEngine.includes('Vision') && caps.totalRamMb < spec.recommendedRamMb) {
    return {
      status: 'limited',
      reason: 'Requires mmproj vision projector & extra RAM; may run slowly.',
    };
  }
  if (spec.inferenceEngine.includes('whisper.cpp') && !caps.whisperNativeAvailable) {
    return {
      status: 'limited',
      reason: 'Downloads real GGML weights; native whisper.cpp .so required for on-device execution.',
    };
  }
  if (spec.format === 'GGUF' && !caps.llamaNativeAvailable) {
    return {
      status: 'limited',
      reason: 'Downloads & verifies real GGUF weights; compile libllama_neha.so via NDK for direct native execution.',
    };
  }
  if (caps.totalRamMb > 0 && caps.totalRamMb < spec.recommendedRamMb) {
    return {
      status: 'limited',
      reason: `Runs near RAM limit (${(spec.recommendedRamMb / 1024).toFixed(1)} GB recommended).`,
    };
  }
  return { status: 'compatible', reason: 'Compatible with device RAM & storage.' };
}

export function loadLocalModelRecords(): Record<string, LocalModelRuntimeRecord> {
  let saved: Record<string, LocalModelRuntimeRecord> = {};
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw) {
      saved = JSON.parse(raw) as Record<string, LocalModelRuntimeRecord>;
    }
  } catch {
    saved = {};
  }
  // Ensure every built-in zero-download profile is always ready to USE immediately
  for (const b of getBuiltInCategoryProfiles()) {
    const prev = saved[b.id];
    saved[b.id] = {
      modelId: b.id,
      state: prev?.active ? 'RUNNING' : 'INSTALLED',
      downloadedBytes: 0,
      totalBytes: 0,
      speedBps: 0,
      etaSeconds: null,
      sha256Verified: true,
      active: Boolean(prev?.active),
      priority: prev?.priority ?? 5,
      estimatedRamMb: 12,
      installedAt: prev?.installedAt ?? 0,
    };
  }
  return saved;
}

export function saveLocalModelRecords(records: Record<string, LocalModelRuntimeRecord>): void {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(records));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCustomModels(): LocalModelSpec[] {
  try {
    const raw = localStorage.getItem(CUSTOM_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LocalModelSpec[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomModels(models: LocalModelSpec[]): void {
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(models));
  } catch {
    // ignore
  }
}

export function loadLocalLlmSettings(): LocalLlmSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_LOCAL_LLM_SETTINGS;
    return { ...DEFAULT_LOCAL_LLM_SETTINGS, ...(JSON.parse(raw) as Partial<LocalLlmSettings>) };
  } catch {
    return DEFAULT_LOCAL_LLM_SETTINGS;
  }
}

export function saveLocalLlmSettings(settings: LocalLlmSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function getAllCatalogModels(): LocalModelSpec[] {
  return [...getBuiltInCategoryProfiles(), ...LOCAL_LLM_CATALOG, ...loadCustomModels()];
}

export function classifyTaskCategory(prompt: string): LocalModelCategoryId {
  const q = prompt.toLowerCase();
  if (/[\u0980-\u09FF]/.test(prompt)) {
    if (/(অসমীয়া|মই|তুমি|আছে|নহয়|নেকি|কেনেকৈ|কৰিব|জানা|হব)/.test(prompt)) return 'assamese';
    return 'bengali';
  }
  if (/[\u0900-\u097F]/.test(prompt)) return 'hindi';

  let bestCat: LocalModelCategoryId = 'general';
  let bestScore = 0;
  for (const cat of LOCAL_MODEL_CATEGORIES) {
    let score = 0;
    for (const kw of cat.taskKeywords) {
      if (q.includes(kw)) score += kw.includes(' ') ? 3 : 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestCat = cat.id;
    }
  }
  return bestCat;
}

export function routePromptToActiveModels(
  prompt: string,
  records: Record<string, LocalModelRuntimeRecord>,
  catalog: LocalModelSpec[]
): { categoryId: LocalModelCategoryId; matchedModels: LocalModelSpec[]; reason: string } {
  const categoryId = classifyTaskCategory(prompt);
  const activeSpecs = catalog
    .filter((m) => records[m.id]?.active && (records[m.id]?.state === 'INSTALLED' || records[m.id]?.state === 'RUNNING'))
    .sort((a, b) => (records[a.id]?.priority ?? 5) - (records[b.id]?.priority ?? 5));

  const exact = activeSpecs.filter((m) => m.categoryId === categoryId);
  if (exact.length > 0) {
    return {
      categoryId,
      matchedModels: exact,
      reason: `Matched active ${LOCAL_MODEL_CATEGORIES.find((c) => c.id === categoryId)?.name || categoryId} model.`,
    };
  }
  if (activeSpecs.length > 0) {
    return {
      categoryId,
      matchedModels: [activeSpecs[0]],
      reason: `No active ${categoryId} model; routed to highest-priority active model (${activeSpecs[0].name}).`,
    };
  }
  return {
    categoryId,
    matchedModels: [],
    reason: 'No downloaded local GGUF model active yet — uses built-in offline specialist brain.',
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function estimateRamUsageMb(spec: LocalModelSpec): number {
  if (spec.isBuiltIn) return 12;
  const fileMb = Math.round(spec.sizeBytes / (1024 * 1024));
  return Math.max(120, Math.round(fileMb * 1.25 + 160));
}
