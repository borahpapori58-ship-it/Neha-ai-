import type { DeviceHealthSnapshot } from '../types';

interface NehaNativeInterface {
  isNativeAndroid: () => boolean;
  hasApiKey: () => boolean;
  openApiKeyScreen: () => void;
  openAccessibilitySettings: () => void;
  isAccessibilityEnabled?: () => boolean;
  startVoiceGuardian: () => void;
  stopVoiceGuardian: () => void;
  setTorch: (enabled: boolean) => boolean;
  launchApp: (appName: string) => boolean;
  openPlayStoreApp?: (query: string, mode: string) => boolean;
  uninstallApp?: (appName: string) => boolean;
  performGesture?: (gesture: string, xPercent: number, yPercent: number, targetText: string) => boolean;
  getDeviceHealthJson: () => string;
  callChatAsync: (requestId: string, payloadJson: string) => void;
  callTtsAsync: (requestId: string, payloadJson: string) => void;
  callTranscribeAsync?: (requestId: string, payloadJson: string) => void;
  playAudioBase64Async?: (requestId: string, base64Data: string, mimeType: string, speed: number) => void;
  speakNativeTtsAsync?: (requestId: string, text: string, langCode: string, rate: number, pitch: number) => void;
  stopNativeAudio?: () => void;
  shareMediaFile?: (base64Data: string, mimeType: string, title: string) => boolean;
  saveMediaToGallery?: (base64Data: string, mimeType: string, filename: string) => boolean;
  getDeviceSpecsJson?: () => string;
  getMediaStatusJson?: () => string;
  callEnhancePromptAsync?: (requestId: string, payloadJson: string) => void;
  callSuggestEditAsync?: (requestId: string, payloadJson: string) => void;
  callGenerateImageAsync?: (requestId: string, payloadJson: string) => void;
  callGenerateVideoAsync?: (requestId: string, payloadJson: string) => void;
  getLocalLlmCapabilitiesJson?: () => string;
  listInstalledLocalModelsJson?: () => string;
  searchHuggingFaceModelsAsync?: (requestId: string, query: string, limit: number) => void;
  startLocalModelDownload?: (modelId: string, downloadUrl: string, filename: string, expectedBytes: number) => void;
  pauseLocalModelDownload?: (modelId: string) => void;
  cancelLocalModelDownload?: (modelId: string) => void;
  deleteLocalModel?: (modelId: string) => boolean;
  saveChatThreadsJson?: (threadsJson: string) => boolean;
  loadChatThreadsJson?: () => string;
  callDirectChatAsync?: (requestId: string, payloadJson: string) => void;
  saveTopicLessonsJson?: (lessonsJson: string) => boolean;
  loadTopicLessonsJson?: () => string;
  callTopicOutlineAsync?: (requestId: string, payloadJson: string) => void;
  callTopicDoubtAsync?: (requestId: string, payloadJson: string) => void;
  openExternalUrl: (url: string) => void;
}

type PendingResolver = (jsonStr: string) => void;

declare global {
  interface Window {
    NehaNative?: NehaNativeInterface;
    __nehaNativeResolve?: (requestId: string, jsonStr: string) => void;
    __nehaNativeAudioStarted?: (requestId: string) => void;
    __nehaNativeBackPressed?: () => boolean;
    __nehaLocalModelProgress?: (modelId: string, stateJson: string) => void;
  }
}

const pendingCalls = new Map<string, PendingResolver>();
const pendingStartCallbacks = new Map<string, () => void>();
let callSeq = 0;

function ensureResolverRegistered() {
  if (typeof window === 'undefined') return;
  if (!window.__nehaNativeResolve) {
    window.__nehaNativeResolve = (requestId: string, jsonStr: string) => {
      pendingStartCallbacks.delete(requestId);
      const resolver = pendingCalls.get(requestId);
      if (resolver) {
        pendingCalls.delete(requestId);
        resolver(jsonStr);
      }
    };
  }
  if (!window.__nehaNativeAudioStarted) {
    window.__nehaNativeAudioStarted = (requestId: string) => {
      const cb = pendingStartCallbacks.get(requestId);
      if (cb) {
        pendingStartCallbacks.delete(requestId);
        cb();
      }
    };
  }
}

export function isNativeAndroid(): boolean {
  try {
    return typeof window !== 'undefined' && Boolean(window.NehaNative?.isNativeAndroid?.());
  } catch {
    return false;
  }
}

export function hasNativeApiKey(): boolean {
  try {
    return Boolean(window.NehaNative?.hasApiKey?.());
  } catch {
    return false;
  }
}

export function openNativeApiKeyScreen(): void {
  try {
    window.NehaNative?.openApiKeyScreen?.();
  } catch {
    // ignore outside native APK
  }
}

export function openNativeAccessibilitySettings(): void {
  try {
    window.NehaNative?.openAccessibilitySettings?.();
  } catch {
    // ignore outside native APK
  }
}

export function startNativeVoiceGuardian(): void {
  try {
    window.NehaNative?.startVoiceGuardian?.();
  } catch {
    // ignore outside native APK
  }
}

export function stopNativeVoiceGuardian(): void {
  try {
    window.NehaNative?.stopVoiceGuardian?.();
  } catch {
    // ignore outside native APK
  }
}

export function setNativeTorch(enabled: boolean): boolean {
  try {
    return Boolean(window.NehaNative?.setTorch?.(enabled));
  } catch {
    return false;
  }
}

export function launchNativeApp(appName: string): boolean {
  try {
    return Boolean(window.NehaNative?.launchApp?.(appName));
  } catch {
    return false;
  }
}

export function isNativeAccessibilityEnabled(): boolean {
  try {
    return Boolean(window.NehaNative?.isAccessibilityEnabled?.());
  } catch {
    return false;
  }
}

export function openPlayStoreApp(query: string, mode: 'install' | 'update'): boolean {
  try {
    return Boolean(window.NehaNative?.openPlayStoreApp?.(query, mode));
  } catch {
    return false;
  }
}

export function uninstallNativeApp(appName: string): boolean {
  try {
    return Boolean(window.NehaNative?.uninstallApp?.(appName));
  } catch {
    return false;
  }
}

export function performNativeGesture(
  gesture: string,
  xPercent = 0.5,
  yPercent = 0.5,
  targetText = ''
): boolean {
  try {
    return Boolean(window.NehaNative?.performGesture?.(gesture, xPercent, yPercent, targetText));
  } catch {
    return false;
  }
}

export function readNativeDeviceHealth(): Partial<DeviceHealthSnapshot> | null {
  try {
    const raw = window.NehaNative?.getDeviceHealthJson?.();
    if (!raw) return null;
    return JSON.parse(raw) as Partial<DeviceHealthSnapshot>;
  } catch {
    return null;
  }
}

export interface NativeChatResult {
  ok: boolean;
  fullText?: string;
  model?: string;
  error?: string;
}

export function callNativeChat(payload: Record<string, unknown>): Promise<NativeChatResult> {
  return new Promise((resolve) => {
    if (!isNativeAndroid() || !window.NehaNative?.callChatAsync) {
      resolve({ ok: false, error: 'Native Android bridge unavailable.' });
      return;
    }
    ensureResolverRegistered();
    const requestId = `chat_${Date.now()}_${++callSeq}`;
    const timer = window.setTimeout(() => {
      pendingCalls.delete(requestId);
      resolve({ ok: false, error: 'Request timed out while contacting Gemini.' });
    }, 90000);

    pendingCalls.set(requestId, (jsonStr) => {
      window.clearTimeout(timer);
      try {
        resolve(JSON.parse(jsonStr) as NativeChatResult);
      } catch {
        resolve({ ok: false, error: 'Could not parse native Gemini response.' });
      }
    });

    try {
      window.NehaNative.callChatAsync(requestId, JSON.stringify(payload));
    } catch {
      window.clearTimeout(timer);
      pendingCalls.delete(requestId);
      resolve({ ok: false, error: 'Failed to dispatch native Gemini chat request.' });
    }
  });
}

export interface NativeTtsResult {
  ok: boolean;
  audioBase64?: string;
  mimeType?: string;
  quotaExceeded?: boolean;
  error?: string;
}

export function callNativeTts(payload: {
  text: string;
  language: string;
  tone: string;
}): Promise<NativeTtsResult> {
  return new Promise((resolve) => {
    if (!isNativeAndroid() || !window.NehaNative?.callTtsAsync) {
      resolve({ ok: false, error: 'Native TTS bridge unavailable.' });
      return;
    }
    ensureResolverRegistered();
    const requestId = `tts_${Date.now()}_${++callSeq}`;
    const timer = window.setTimeout(() => {
      pendingCalls.delete(requestId);
      resolve({ ok: false, error: 'TTS request timed out.' });
    }, 16000);

    pendingCalls.set(requestId, (jsonStr) => {
      window.clearTimeout(timer);
      try {
        resolve(JSON.parse(jsonStr) as NativeTtsResult);
      } catch {
        resolve({ ok: false, error: 'Could not parse native TTS response.' });
      }
    });

    try {
      window.NehaNative.callTtsAsync(requestId, JSON.stringify(payload));
    } catch {
      window.clearTimeout(timer);
      pendingCalls.delete(requestId);
      resolve({ ok: false, error: 'Failed to dispatch native TTS request.' });
    }
  });
}

export interface NativeTranscribeResult {
  ok: boolean;
  transcript?: string;
  error?: string;
}

export function callNativeTranscribe(payload: {
  audioBase64: string;
  mimeType: string;
  language: string;
}): Promise<NativeTranscribeResult> {
  return new Promise((resolve) => {
    if (!isNativeAndroid() || !window.NehaNative?.callTranscribeAsync) {
      resolve({ ok: false, error: 'Native transcribe bridge unavailable.' });
      return;
    }
    ensureResolverRegistered();
    const requestId = `tr_${Date.now()}_${++callSeq}`;
    const timer = window.setTimeout(() => {
      pendingCalls.delete(requestId);
      resolve({ ok: false, error: 'Audio transcription timed out.' });
    }, 15000);

    pendingCalls.set(requestId, (jsonStr) => {
      window.clearTimeout(timer);
      try {
        resolve(JSON.parse(jsonStr) as NativeTranscribeResult);
      } catch {
        resolve({ ok: false, error: 'Could not parse native transcript response.' });
      }
    });

    try {
      window.NehaNative.callTranscribeAsync(requestId, JSON.stringify(payload));
    } catch {
      window.clearTimeout(timer);
      pendingCalls.delete(requestId);
      resolve({ ok: false, error: 'Failed to dispatch native transcription.' });
    }
  });
}

export function playNativeAudio(
  base64Data: string,
  mimeType: string,
  speed: number,
  onStart?: () => void
): Promise<boolean> {
  return new Promise((resolve) => {
    if (!isNativeAndroid() || !window.NehaNative?.playAudioBase64Async) {
      resolve(false);
      return;
    }
    ensureResolverRegistered();
    const requestId = `play_${Date.now()}_${++callSeq}`;
    if (onStart) {
      pendingStartCallbacks.set(requestId, onStart);
    }
    const timer = window.setTimeout(() => {
      pendingStartCallbacks.delete(requestId);
      pendingCalls.delete(requestId);
      resolve(false);
    }, 60000);

    pendingCalls.set(requestId, (jsonStr) => {
      window.clearTimeout(timer);
      pendingStartCallbacks.delete(requestId);
      try {
        const parsed = JSON.parse(jsonStr) as { ok?: boolean };
        resolve(Boolean(parsed.ok));
      } catch {
        resolve(false);
      }
    });

    try {
      window.NehaNative.playAudioBase64Async(requestId, base64Data, mimeType || 'audio/wav', speed);
    } catch {
      window.clearTimeout(timer);
      pendingStartCallbacks.delete(requestId);
      pendingCalls.delete(requestId);
      resolve(false);
    }
  });
}

export function speakNativeTts(
  text: string,
  langCode: string,
  rate: number,
  pitch: number,
  onStart?: () => void
): Promise<boolean> {
  return new Promise((resolve) => {
    if (!isNativeAndroid() || !window.NehaNative?.speakNativeTtsAsync) {
      resolve(false);
      return;
    }
    ensureResolverRegistered();
    const requestId = `ntts_${Date.now()}_${++callSeq}`;
    if (onStart) {
      pendingStartCallbacks.set(requestId, onStart);
    }
    const timer = window.setTimeout(() => {
      pendingStartCallbacks.delete(requestId);
      pendingCalls.delete(requestId);
      resolve(false);
    }, 45000);

    pendingCalls.set(requestId, (jsonStr) => {
      window.clearTimeout(timer);
      pendingStartCallbacks.delete(requestId);
      try {
        const parsed = JSON.parse(jsonStr) as { ok?: boolean };
        resolve(Boolean(parsed.ok));
      } catch {
        resolve(false);
      }
    });

    try {
      window.NehaNative.speakNativeTtsAsync(requestId, text, langCode, rate, pitch);
    } catch {
      window.clearTimeout(timer);
      pendingStartCallbacks.delete(requestId);
      pendingCalls.delete(requestId);
      resolve(false);
    }
  });
}

export function stopNativeAudio(): void {
  try {
    window.NehaNative?.stopNativeAudio?.();
  } catch {
    // ignore outside native APK
  }
}

export function shareNativeMedia(base64Data: string, mimeType: string, title: string): boolean {
  try {
    if (!isNativeAndroid() || !window.NehaNative?.shareMediaFile) return false;
    return Boolean(window.NehaNative.shareMediaFile(base64Data, mimeType, title));
  } catch {
    return false;
  }
}

export function saveNativeMediaToGallery(
  base64Data: string,
  mimeType: string,
  filename: string
): boolean {
  try {
    if (!isNativeAndroid() || !window.NehaNative?.saveMediaToGallery) return false;
    return Boolean(window.NehaNative.saveMediaToGallery(base64Data, mimeType, filename));
  } catch {
    return false;
  }
}

export interface NativeDeviceSpecs {
  model?: string;
  manufacturer?: string;
  androidVersion?: string;
  sdkInt?: number;
  cpuAbi?: string;
  cpuCores?: number;
  totalRamMb?: number;
  availRamMb?: number;
  totalStorageGb?: number;
  availStorageGb?: number;
}

export function readNativeDeviceSpecs(): NativeDeviceSpecs | null {
  try {
    const raw = window.NehaNative?.getDeviceSpecsJson?.();
    if (!raw) return null;
    return JSON.parse(raw) as NativeDeviceSpecs;
  } catch {
    return null;
  }
}

export interface NativeMediaStatus {
  geminiConfigured?: boolean;
  singleKeyMode?: boolean;
  cloudImageGeneration?: string;
  cloudVideoGeneration?: string;
  note?: string;
}

export function readNativeMediaStatus(): NativeMediaStatus | null {
  try {
    const raw = window.NehaNative?.getMediaStatusJson?.();
    if (!raw) return null;
    return JSON.parse(raw) as NativeMediaStatus;
  } catch {
    return null;
  }
}

function dispatchNativeMediaCall<T>(
  prefix: string,
  timeoutMs: number,
  invoker: ((requestId: string, payloadJson: string) => void) | undefined,
  payload: Record<string, unknown>,
  fallbackError: string
): Promise<T> {
  return new Promise((resolve) => {
    if (!isNativeAndroid() || !invoker) {
      resolve({ ok: false, error: fallbackError } as T);
      return;
    }
    ensureResolverRegistered();
    const requestId = `${prefix}_${Date.now()}_${++callSeq}`;
    const timer = window.setTimeout(() => {
      pendingCalls.delete(requestId);
      resolve({ ok: false, error: 'Request timed out.' } as T);
    }, timeoutMs);

    pendingCalls.set(requestId, (jsonStr) => {
      window.clearTimeout(timer);
      try {
        resolve(JSON.parse(jsonStr) as T);
      } catch {
        resolve({ ok: false, error: fallbackError } as T);
      }
    });

    try {
      invoker(requestId, JSON.stringify(payload));
    } catch {
      window.clearTimeout(timer);
      pendingCalls.delete(requestId);
      resolve({ ok: false, error: fallbackError } as T);
    }
  });
}

export interface NativeEnhancePromptResult {
  ok: boolean;
  enhancedPrompt?: string;
  model?: string;
  error?: string;
}

export function callNativeEnhancePrompt(payload: Record<string, unknown>): Promise<NativeEnhancePromptResult> {
  return dispatchNativeMediaCall<NativeEnhancePromptResult>(
    'enh',
    25000,
    window.NehaNative?.callEnhancePromptAsync?.bind(window.NehaNative),
    payload,
    'Prompt enhancer bridge unavailable.'
  );
}

export interface NativeSuggestEditResult {
  ok: boolean;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  blur?: number;
  filter?: string;
  summary?: string;
  error?: string;
}

export function callNativeSuggestEdit(payload: Record<string, unknown>): Promise<NativeSuggestEditResult> {
  return dispatchNativeMediaCall<NativeSuggestEditResult>(
    'editp',
    25000,
    window.NehaNative?.callSuggestEditAsync?.bind(window.NehaNative),
    payload,
    'Smart look bridge unavailable.'
  );
}

export interface NativeGenerateImageResult {
  ok: boolean;
  paidRequired?: boolean;
  imageBase64?: string;
  mimeType?: string;
  model?: string;
  error?: string;
}

export function callNativeGenerateImage(payload: Record<string, unknown>): Promise<NativeGenerateImageResult> {
  return dispatchNativeMediaCall<NativeGenerateImageResult>(
    'imggen',
    60000,
    window.NehaNative?.callGenerateImageAsync?.bind(window.NehaNative),
    payload,
    'AI image generator bridge unavailable.'
  );
}

export interface NativeGenerateVideoResult {
  ok: boolean;
  paidRequired?: boolean;
  videoBase64?: string;
  mimeType?: string;
  model?: string;
  error?: string;
}

export function callNativeGenerateVideo(payload: Record<string, unknown>): Promise<NativeGenerateVideoResult> {
  return dispatchNativeMediaCall<NativeGenerateVideoResult>(
    'vidgen',
    98000,
    window.NehaNative?.callGenerateVideoAsync?.bind(window.NehaNative),
    payload,
    'AI video generator bridge unavailable.'
  );
}

export function readNativeLocalCapabilities(): Record<string, unknown> | null {
  try {
    const raw = window.NehaNative?.getLocalLlmCapabilitiesJson?.();
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function readNativeInstalledModels(): Record<string, { localPath?: string; sizeBytes?: number; sha256?: string; installedAt?: number }> {
  try {
    const raw = window.NehaNative?.listInstalledLocalModelsJson?.();
    return raw ? (JSON.parse(raw) as Record<string, { localPath?: string; sizeBytes?: number; sha256?: string; installedAt?: number }>) : {};
  } catch {
    return {};
  }
}

export function searchNativeHuggingFace(query: string, limit = 10): Promise<{ ok: boolean; models?: Array<{ repoId: string; author: string; downloads: number; likes: number; license: string }>; error?: string }> {
  return new Promise((resolve) => {
    if (!isNativeAndroid() || !window.NehaNative?.searchHuggingFaceModelsAsync) {
      resolve({ ok: false, error: 'Native HF search unavailable.' });
      return;
    }
    ensureResolverRegistered();
    const requestId = `hf_${Date.now()}_${++callSeq}`;
    const timer = window.setTimeout(() => {
      pendingCalls.delete(requestId);
      resolve({ ok: false, error: 'Hugging Face search timed out.' });
    }, 15000);
    pendingCalls.set(requestId, (jsonStr) => {
      window.clearTimeout(timer);
      try {
        resolve(JSON.parse(jsonStr));
      } catch {
        resolve({ ok: false, error: 'Could not parse HF search result.' });
      }
    });
    window.NehaNative.searchHuggingFaceModelsAsync(requestId, query, limit);
  });
}

export function startNativeModelDownload(modelId: string, url: string, filename: string, expectedBytes: number): boolean {
  try {
    if (!isNativeAndroid() || !window.NehaNative?.startLocalModelDownload) return false;
    window.NehaNative.startLocalModelDownload(modelId, url, filename, expectedBytes);
    return true;
  } catch {
    return false;
  }
}

export function pauseNativeModelDownload(modelId: string): void {
  try {
    window.NehaNative?.pauseLocalModelDownload?.(modelId);
  } catch {
    // ignore
  }
}

export function cancelNativeModelDownload(modelId: string): void {
  try {
    window.NehaNative?.cancelLocalModelDownload?.(modelId);
  } catch {
    // ignore
  }
}

export function deleteNativeLocalModel(modelId: string): boolean {
  try {
    return Boolean(window.NehaNative?.deleteLocalModel?.(modelId));
  } catch {
    return false;
  }
}

export function saveNativeChatThreads(threadsJson: string): boolean {
  try {
    return Boolean(window.NehaNative?.saveChatThreadsJson?.(threadsJson));
  } catch {
    return false;
  }
}

export function loadNativeChatThreads(): string | null {
  try {
    return window.NehaNative?.loadChatThreadsJson?.() || null;
  } catch {
    return null;
  }
}

export function callNativeDirectChat(payload: Record<string, unknown>): Promise<NativeChatResult> {
  return dispatchNativeMediaCall<NativeChatResult>(
    'dchat',
    65000,
    window.NehaNative?.callDirectChatAsync?.bind(window.NehaNative),
    payload,
    'Direct chat bridge unavailable.'
  );
}

export function saveNativeTopicLessons(lessonsJson: string): boolean {
  try {
    return Boolean(window.NehaNative?.saveTopicLessonsJson?.(lessonsJson));
  } catch {
    return false;
  }
}

export function loadNativeTopicLessons(): string | null {
  try {
    return window.NehaNative?.loadTopicLessonsJson?.() || null;
  } catch {
    return null;
  }
}

export function callNativeTopicOutline(payload: Record<string, unknown>): Promise<{ ok: boolean; outline?: Record<string, unknown>; model?: string; error?: string }> {
  return dispatchNativeMediaCall(
    'tout',
    55000,
    window.NehaNative?.callTopicOutlineAsync?.bind(window.NehaNative),
    payload,
    'Topic outline bridge unavailable.'
  );
}

export function callNativeTopicDoubt(payload: Record<string, unknown>): Promise<{ ok: boolean; answer?: string; model?: string; error?: string }> {
  return dispatchNativeMediaCall(
    'tdoubt',
    35000,
    window.NehaNative?.callTopicDoubtAsync?.bind(window.NehaNative),
    payload,
    'Topic doubt bridge unavailable.'
  );
}


