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
  playAudioBase64Async?: (requestId: string, base64Data: string, mimeType: string, speed: number) => void;
  speakNativeTtsAsync?: (requestId: string, text: string, langCode: string, rate: number, pitch: number) => void;
  stopNativeAudio?: () => void;
  openExternalUrl: (url: string) => void;
}

type PendingResolver = (jsonStr: string) => void;

declare global {
  interface Window {
    NehaNative?: NehaNativeInterface;
    __nehaNativeResolve?: (requestId: string, jsonStr: string) => void;
    __nehaNativeAudioStarted?: (requestId: string) => void;
    __nehaNativeBackPressed?: () => boolean;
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
    }, 8500);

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
