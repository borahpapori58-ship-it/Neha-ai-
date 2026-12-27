import type {
  AiOperatingMode,
  AuthorizedVoiceProfile,
  CustomAvatarConfig,
  IntruderCapture,
  MemoryItem,
  OwnerVoiceProfile,
  ReminderItem,
  TouchGuardSettings,
  TranscriptMessage,
  UserProfile,
  VoiceIdentityPolicy,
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
  authorizedVoices: 'neha_ai_authorized_voices_v2',
  voicePolicy: 'neha_ai_voice_policy_v2',
  aiMode: 'neha_ai_operating_mode_v1',
  offlineModelId: 'neha_ai_offline_model_id_v1',
  customAvatarMeta: 'neha_ai_custom_avatar_meta_v1',
} as const;

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  language: 'auto',
  offlineLanguage: 'hi-IN',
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
  // Strip large binary mediaPreview payloads before writing localStorage quota
  const safe = messages.slice(-120).map((m) =>
    m.mediaPreview && m.mediaPreview.dataUrl.length > 80_000
      ? { ...m, mediaPreview: undefined }
      : m
  );
  writeJson(KEYS.messages, safe);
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

export function loadAuthorizedVoices(): AuthorizedVoiceProfile[] {
  const list = readJson<AuthorizedVoiceProfile[]>(KEYS.authorizedVoices, []);
  if (list.length > 0) return list;
  // Migrate legacy single owner profile seamlessly
  const legacy = loadOwnerVoiceProfile();
  if (legacy) {
    const migrated: AuthorizedVoiceProfile = {
      ...legacy,
      id: 'owner_primary',
      name: 'Owner',
      role: 'owner',
      enabled: true,
      sampleDurationSec: legacy.sampleDurationSec || 4,
      samplesCount: legacy.samplesCount || 1,
    };
    writeJson(KEYS.authorizedVoices, [migrated]);
    return [migrated];
  }
  return [];
}

export function saveAuthorizedVoices(list: AuthorizedVoiceProfile[]): void {
  writeJson(KEYS.authorizedVoices, list);
  const owner = list.find((p) => p.role === 'owner' && p.enabled) || list.find((p) => p.enabled) || null;
  saveOwnerVoiceProfile(
    owner
      ? {
          enrolledAt: owner.enrolledAt,
          avgPitchHz: owner.avgPitchHz,
          spectralCentroid: owner.spectralCentroid,
          zcr: owner.zcr,
          bands: owner.bands,
          sampleDurationSec: owner.sampleDurationSec,
          samplesCount: owner.samplesCount,
        }
      : null
  );
}

export function loadVoicePolicy(): VoiceIdentityPolicy {
  return readJson<VoiceIdentityPolicy>(KEYS.voicePolicy, 'authorized_only');
}

export function saveVoicePolicy(policy: VoiceIdentityPolicy): void {
  writeJson(KEYS.voicePolicy, policy);
}

export function loadOwnerVoiceOnly(): boolean {
  return readJson<boolean>(KEYS.ownerVoiceOnly, false);
}

export function saveOwnerVoiceOnly(enabled: boolean): void {
  writeJson(KEYS.ownerVoiceOnly, enabled);
}

export function loadAiMode(): AiOperatingMode {
  return readJson<AiOperatingMode>(KEYS.aiMode, 'hybrid');
}

export function saveAiMode(mode: AiOperatingMode): void {
  writeJson(KEYS.aiMode, mode);
}

export function loadOfflineModelId(): string {
  return readJson<string>(KEYS.offlineModelId, 'auto');
}

export function saveOfflineModelId(id: string): void {
  writeJson(KEYS.offlineModelId, id);
}

export function loadCustomAvatarMeta(): CustomAvatarConfig {
  return readJson<CustomAvatarConfig>(KEYS.customAvatarMeta, { kind: 'default' });
}

export function saveCustomAvatarMeta(meta: CustomAvatarConfig): void {
  writeJson(KEYS.customAvatarMeta, {
    kind: meta.kind,
    name: meta.name,
    updatedAt: meta.updatedAt,
  });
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
