export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking';

export type AppScreen = 'login' | 'profile' | 'main' | 'settings';

export type SettingsTab =
  | 'general'
  | 'voice'
  | 'guard'
  | 'alarms'
  | 'device'
  | 'studio'
  | 'memory'
  | 'profile'
  | 'android';

export type AuthMethod = 'google_local' | 'guest';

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
  actionLink?: ActionLink;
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
  bands: number[]; // 8 normalized energy bands
}

export interface AndroidSourceFile {
  path: string;
  label: string;
  language: 'java' | 'xml' | 'gradle' | 'text';
  phase: string;
  description: string;
  content: string;
}
