export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking';

export type AppScreen =
  | 'login'
  | 'profile'
  | 'main'
  | 'settings'
  | 'media_studio'
  | 'local_llms'
  | 'chat_screen'
  | 'topic_explain';

export type MediaStudioSection = 'image_gen' | 'image_edit' | 'video_gen' | 'video_edit' | 'library';

export type SettingsTab =
  | 'general'
  | 'local_llms'
  | 'chat'
  | 'topic_explain'
  | 'voice'
  | 'guard'
  | 'alarms'
  | 'device'
  | 'studio'
  | 'media'
  | 'avatar'
  | 'offline'
  | 'memory'
  | 'profile'
  | 'theme'
  | 'issues'
  | 'android';

export type AuthMethod = 'google_local' | 'guest';

export type AiOperatingMode = 'hybrid' | 'online' | 'offline';

export type VoiceIdentityPolicy = 'authorized_only' | 'multi_authorized';

export interface UserProfile {
  name: string;
  gender: string;
  caste: string;
  age: string;
  email?: string;
  authMethod: AuthMethod;
  profileCompleted: boolean;
}

export interface ActionLink {
  label: string;
  url: string;
  kind: 'web' | 'tel' | 'whatsapp';
}

export interface TranscriptMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  timestamp: string;
  streaming?: boolean;
  attachmentName?: string;
  speakerName?: string;
  actionLink?: ActionLink;
  mediaPreview?: {
    kind: 'image' | 'video';
    dataUrl: string;
    title: string;
  };
}

export interface MemoryItem {
  id: string;
  text: string;
  createdAt: string;
}

export interface ReminderItem {
  id: string;
  title: string;
  kind: 'alarm' | 'reminder';
  triggerAt: number;
  triggered: boolean;
  createdAt: number;
}

export interface VoiceSettings {
  language: string; // e.g. 'auto', 'en-IN', 'en-US', 'hi-IN', 'as-IN'
  offlineLanguage?: string; // separate offline preference
  voiceURI: string;
  speechRate: number;
  speechPitch: number;
  continuousMode: boolean;
  voiceGuardian: boolean;
  autoSpeak: boolean;
}

export interface FileAttachmentPayload {
  name: string;
  mimeType: string;
  base64Data?: string;
  textContent?: string;
  sizeLabel: string;
}

export type NehaActionType =
  | 'add_reminder'
  | 'touch_guard'
  | 'save_memory'
  | 'forget_memory'
  | 'launch_app'
  | 'install_app'
  | 'update_app'
  | 'uninstall_app'
  | 'gesture_action'
  | 'open_url'
  | 'open_settings'
  | 'open_media_studio'
  | 'open_camera'
  | 'take_screenshot'
  | 'flashlight'
  | 'toggle_voice_guardian'
  | 'toggle_mute'
  | 'set_speech_rate'
  | 'clear_transcript'
  | 'device_report'
  | 'show_intruder_photos'
  | 'call_link'
  | 'whatsapp_link';

export interface NehaAction {
  type: NehaActionType;
  title?: string;
  triggerAtIso?: string;
  delaySeconds?: number;
  kind?: 'alarm' | 'reminder';
  enabled?: boolean;
  muted?: boolean;
  rate?: number;
  facing?: 'user' | 'environment';
  phone?: string;
  text?: string;
  query?: string;
  clearAll?: boolean;
  name?: string;
  gesture?:
    | 'tap'
    | 'swipe_up'
    | 'swipe_down'
    | 'swipe_left'
    | 'swipe_right'
    | 'back'
    | 'home'
    | 'click_text';
  x?: number;
  y?: number;
  url?: string;
  label?: string;
  tab?: SettingsTab;
  section?: MediaStudioSection;
}

export interface DeviceHealthSnapshot {
  batteryLevel: string;
  charging: string;
  online: boolean;
  memoryGb: string;
  storageInfo: string;
  screen: string;
  timezone: string;
  platform: string;
  language: string;
  micPermission: string;
  batteryShort?: string;
  batteryStateShort?: string;
  storageShort?: string;
  ramShort?: string;
  isCharging?: boolean;
}

export type NehaTone =
  | 'normal'
  | 'funny'
  | 'laugh'
  | 'angry'
  | 'sad'
  | 'cry'
  | 'excited'
  | 'romantic'
  | 'whisper';

export interface WeatherSnapshot {
  city: string;
  temperatureC: number;
  feelsLikeC: number;
  humidity: number;
  windKmh: number;
  tempMaxC: number;
  tempMinC: number;
  condition: string;
  code: number;
  isDay: boolean;
  updatedAt: number;
}

export interface IntruderCapture {
  id: string;
  timestamp: string;
  reason: string;
  photoDataUrl?: string;
}

export interface TouchGuardSettings {
  alarmEnabled: boolean;
  cameraCaptureEnabled: boolean;
}

export interface OwnerVoiceProfile {
  enrolledAt: string;
  avgPitchHz: number;
  spectralCentroid: number;
  zcr: number;
  bands: number[]; // 20 fine log-spaced bands (v2) or legacy 8 bands (v1)
  rolloff85Hz?: number;
  flatness?: number;
  pitchStdHz?: number;
  version?: number;
  sampleDurationSec?: number;
  samplesCount?: number;
}

export interface AuthorizedVoiceProfile extends OwnerVoiceProfile {
  id: string;
  name: string;
  role: 'owner' | 'family' | 'authorized';
  enabled: boolean;
  lastMatchedAt?: string;
  qualityScore?: number; // 0..100
}

export interface VoiceMatchResult {
  matchedProfile: AuthorizedVoiceProfile | null;
  confidence: number; // 0..1
  status: 'authorized' | 'uncertain' | 'unknown';
  audioQuality: 'good' | 'fair' | 'poor';
  reason: string;
}

export type MediaLibraryCategory =
  | 'generated_image'
  | 'edited_image'
  | 'generated_video'
  | 'edited_video'
  | 'imported'
  | 'prompt';

export interface MediaLibraryItem {
  id: string;
  title: string;
  category: MediaLibraryCategory;
  mimeType: string;
  dataUrl: string; // image/video data URL or text prompt
  originalDataUrl?: string; // for before/after comparison in image viewer
  prompt?: string;
  notes?: string;
  provider: string;
  createdAt: number;
  width?: number;
  height?: number;
  durationSec?: number;
  sizeBytes?: number;
}

export type AvatarMediaKind = 'default' | 'image' | 'video' | 'model3d';

export interface CustomAvatarConfig {
  kind: AvatarMediaKind;
  id?: string;
  dataUrl?: string; // object URL or data URL for images/videos/GLB
  blob?: Blob;      // stored natively in IndexedDB so huge videos/GLBs work smoothly
  mimeType?: string;
  name?: string;
  sizeBytes?: number;
  updatedAt?: number;
}

export interface AvatarLibraryItem {
  id: string;
  kind: Exclude<AvatarMediaKind, 'default'>;
  name: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  createdAt: number;
}

export interface OfflineAiModelSpec {
  id: string;
  category: string;
  name: string;
  version: string;
  engineType: 'built_in_local';
  sizeLabel: string;
  ramRequired: string;
  languages: string;
  capabilities: string;
  status: 'ready';
}

export interface AndroidSourceFile {
  path: string;
  label: string;
  language: 'java' | 'xml' | 'gradle' | 'text';
  phase: string;
  description: string;
  content: string;
}
