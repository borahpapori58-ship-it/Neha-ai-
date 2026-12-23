import type {
  IntruderCapture,
  MemoryItem,
  OwnerVoiceProfile,
  ReminderItem,
  TouchGuardSettings,
  TranscriptMessage,
  UserProfile,
  VoiceSettings,
} from '../types';

const KEYS = {
  profile: 'neha_ai_profile_v1',
  messages: 'neha_ai_messages_v1',
  memories: 'neha_ai_memories_v1',
  reminders: 'neha_ai_reminders_v1',
  voice: 'neha_ai_voice_v1',
  touchGuard: 'neha_ai_touch_guard_v1',
  touchGuardSettings: 'neha_ai_touch_guard_settings_v1',
  intruderCaptures: 'neha_ai_intruder_captures_v1',
  ownerVoice: 'neha_ai_owner_voice_v1',
  ownerVoiceOnly: 'neha_ai_owner_voice_only_v1',
} as const;

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  language: 'auto',
  voiceURI: '',
  speechRate: 0.98,
  speechPitch: 1.06,
  continuousMode: true,
  voiceGuardian: false,
  autoSpeak: true,
};

export const DEFAULT_TOUCH_GUARD_SETTINGS: TouchGuardSettings = {
  alarmEnabled: true,
  cameraCaptureEnabled: true,
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota/storage denial gracefully
  }
}

export function loadProfile(): UserProfile | null {
  return readJson<UserProfile | null>(KEYS.profile, null);
}

export function saveProfile(profile: UserProfile | null): void {
  if (!profile) {
    try {
      localStorage.removeItem(KEYS.profile);
    } catch {
      // ignore
    }
    return;
  }
  writeJson(KEYS.profile, profile);
}

export function loadMessages(): TranscriptMessage[] {
  return readJson<TranscriptMessage[]>(KEYS.messages, []);
}

export function saveMessages(messages: TranscriptMessage[]): void {
  writeJson(KEYS.messages, messages.slice(-120));
}

export function loadMemories(): MemoryItem[] {
  return readJson<MemoryItem[]>(KEYS.memories, []);
}

export function saveMemories(memories: MemoryItem[]): void {
  writeJson(KEYS.memories, memories.slice(0, 250));
}

export function loadReminders(): ReminderItem[] {
  return readJson<ReminderItem[]>(KEYS.reminders, []);
}

export function saveReminders(reminders: ReminderItem[]): void {
  writeJson(KEYS.reminders, reminders);
}

export function loadVoiceSettings(): VoiceSettings {
  return {
    ...DEFAULT_VOICE_SETTINGS,
    ...readJson<Partial<VoiceSettings>>(KEYS.voice, {}),
  };
}

export function saveVoiceSettings(settings: VoiceSettings): void {
  writeJson(KEYS.voice, settings);
}

export function loadTouchGuard(): boolean {
  return readJson<boolean>(KEYS.touchGuard, false);
}

export function saveTouchGuard(enabled: boolean): void {
  writeJson(KEYS.touchGuard, enabled);
}

export function loadTouchGuardSettings(): TouchGuardSettings {
  return {
    ...DEFAULT_TOUCH_GUARD_SETTINGS,
    ...readJson<Partial<TouchGuardSettings>>(KEYS.touchGuardSettings, {}),
  };
}

export function saveTouchGuardSettings(settings: TouchGuardSettings): void {
  writeJson(KEYS.touchGuardSettings, settings);
}

export function loadIntruderCaptures(): IntruderCapture[] {
  return readJson<IntruderCapture[]>(KEYS.intruderCaptures, []);
}

export function saveIntruderCaptures(items: IntruderCapture[]): void {
  writeJson(KEYS.intruderCaptures, items.slice(0, 10));
}

export function loadOwnerVoiceProfile(): OwnerVoiceProfile | null {
  return readJson<OwnerVoiceProfile | null>(KEYS.ownerVoice, null);
}

export function saveOwnerVoiceProfile(profile: OwnerVoiceProfile | null): void {
  if (!profile) {
    try {
      localStorage.removeItem(KEYS.ownerVoice);
    } catch {
      // ignore
    }
    return;
  }
  writeJson(KEYS.ownerVoice, profile);
}

export function loadOwnerVoiceOnly(): boolean {
  return readJson<boolean>(KEYS.ownerVoiceOnly, false);
}

export function saveOwnerVoiceOnly(enabled: boolean): void {
  writeJson(KEYS.ownerVoiceOnly, enabled);
}

export function formatShortTime(date: Date = new Date()): string {
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}
