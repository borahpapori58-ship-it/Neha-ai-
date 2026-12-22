import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Brain,
  Camera,
  Check,
  Code2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FileUp,
  LogOut,
  Mic,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  UserRound,
} from 'lucide-react';
import { ANDROID_SOURCE_FILES } from '../data/androidSourceFiles';
import { readDeviceHealth } from '../utils/deviceHealth';
import { enrollOwnerVoice } from '../utils/ownerVoice';
import {
  isNativeAndroid,
  openNativeAccessibilitySettings,
  openNativeApiKeyScreen,
  startNativeVoiceGuardian,
} from '../utils/nativeBridge';
import type {
  DeviceHealthSnapshot,
  FileAttachmentPayload,
  IntruderCapture,
  MemoryItem,
  OwnerVoiceProfile,
  ReminderItem,
  SettingsTab,
  TouchGuardSettings,
  UserProfile,
  VoiceSettings,
} from '../types';

interface SettingsScreenProps {
  initialTab: SettingsTab;
  profile: UserProfile;
  voiceSettings: VoiceSettings;
  availableVoices: SpeechSynthesisVoice[];
  touchGuardActive: boolean;
  touchGuardSettings: TouchGuardSettings;
  intruderCaptures: IntruderCapture[];
  ownerVoiceProfile: OwnerVoiceProfile | null;
  ownerVoiceOnly: boolean;
  memories: MemoryItem[];
  reminders: ReminderItem[];
  healthStatus: { checked: boolean; configured: boolean; model: string };
  onBack: () => void;
  onRefreshHealth: () => void;
  onUpdateVoiceSettings: (next: VoiceSettings) => void;
  onToggleTouchGuard: (enabled: boolean) => void;
  onUpdateTouchGuardSettings: (next: TouchGuardSettings) => void;
  onDeleteIntruderCapture: (id: string) => void;
  onClearIntruderCaptures: () => void;
  onSaveOwnerVoiceProfile: (next: OwnerVoiceProfile | null) => void;
  onToggleOwnerVoiceOnly: (enabled: boolean) => void;
  onAddMemory: (text: string) => void;
  onDeleteMemory: (id: string) => void;
  onClearTranscript: () => void;
  onAddReminder: (title: string, kind: 'alarm' | 'reminder', triggerAt: number) => void;
  onDeleteReminder: (id: string) => void;
  onSaveProfile: (next: UserProfile) => void;
  onLogout: () => void;
  onAnalyzeAttachment: (prompt: string, attachment: FileAttachmentPayload) => void;
}

const NAV_ITEMS: Array<{ id: SettingsTab; label: string; icon: typeof Brain }> = [
  { id: 'general', label: 'Gemini AI', icon: Sparkles },
  { id: 'voice', label: 'Voice Guardian', icon: Mic },
  { id: 'guard', label: 'Touch Guard', icon: Shield },
  { id: 'alarms', label: 'Alarms & Reminders', icon: Bell },
  { id: 'device', label: 'Device & Permissions', icon: Cpu },
  { id: 'studio', label: 'Files & Analysis', icon: FileUp },
  { id: 'memory', label: 'Memory & Privacy', icon: Brain },
  { id: 'profile', label: 'Profile & Account', icon: UserRound },
  { id: 'android', label: 'Android Java Source', icon: Code2 },
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function Toggle3D({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      data-checked={checked ? 'true' : 'false'}
      onClick={() => !disabled && onChange(!checked)}
      className="neha-3d-toggle-track focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 disabled:cursor-not-allowed disabled:opacity-45"
    >
      <span className="neha-3d-toggle-thumb" aria-hidden="true" />
    </button>
  );
}

export function SettingsScreen({
  initialTab,
  profile,
  voiceSettings,
  availableVoices,
  touchGuardActive,
  touchGuardSettings,
  intruderCaptures,
  ownerVoiceProfile,
  ownerVoiceOnly,
  memories,
  reminders,
  healthStatus,
  onBack,
  onRefreshHealth,
  onUpdateVoiceSettings,
  onToggleTouchGuard,
  onUpdateTouchGuardSettings,
  onDeleteIntruderCapture,
  onClearIntruderCaptures,
  onSaveOwnerVoiceProfile,
  onToggleOwnerVoiceOnly,
  onAddMemory,
  onDeleteMemory,
  onClearTranscript,
  onAddReminder,
  onDeleteReminder,
  onSaveProfile,
  onLogout,
  onAnalyzeAttachment,
}: SettingsScreenProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [device, setDevice] = useState<DeviceHealthSnapshot | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [enrollPct, setEnrollPct] = useState(0);
  const [enrollError, setEnrollError] = useState('');

  // Memory form
  const [newMemory, setNewMemory] = useState('');

  // Reminder form
  const [remTitle, setRemTitle] = useState('');
  const [remKind, setRemKind] = useState<'alarm' | 'reminder'>('reminder');
  const [remMinutes, setRemMinutes] = useState('5');

  // Profile form
  const [pName, setPName] = useState(profile.name);
  const [pGender, setPGender] = useState(profile.gender);
  const [pCaste, setPCaste] = useState(profile.caste);
  const [pAge, setPAge] = useState(profile.age);
  const [profileSaved, setProfileSaved] = useState(false);

  // Studio attachment form
  const [attachment, setAttachment] = useState<FileAttachmentPayload | null>(null);
  const [studioPrompt, setStudioPrompt] = useState('Summarize this file clearly and explain key takeaways.');
  const [studioError, setStudioError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Android source viewer
  const [selectedFilePath, setSelectedFilePath] = useState<string>(ANDROID_SOURCE_FILES[0].path);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (tab === 'device') {
      readDeviceHealth().then(setDevice).catch(() => {});
    }
  }, [tab]);

  const selectedAndroidFile =
    ANDROID_SOURCE_FILES.find((f) => f.path === selectedFilePath) || ANDROID_SOURCE_FILES[0];

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setStudioError('');
    if (!file) return;
    if (file.size > 7 * 1024 * 1024) {
      setStudioError('Please choose a file smaller than 7 MB.');
      return;
    }

    const mime = file.type || 'text/plain';
    const isTextLike =
      mime.startsWith('text/') ||
      mime === 'application/json' ||
      mime === 'application/xml' ||
      /\.(txt|md|csv|json|xml|java|py|js|ts|html|css|sql|php|rs|go|cpp|c|kt|gradle)$/i.test(
        file.name
      );

    const reader = new FileReader();
    reader.onload = () => {
      if (isTextLike && typeof reader.result === 'string') {
        setAttachment({
          name: file.name,
          mimeType: mime.startsWith('text/') || mime.includes('json') || mime.includes('xml') ? mime : 'text/plain',
          textContent: reader.result,
          sizeLabel: formatFileSize(file.size),
        });
      } else if (typeof reader.result === 'string') {
        const commaIdx = reader.result.indexOf(',');
        const base64Data = commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result;
        setAttachment({
          name: file.name,
          mimeType: mime,
          base64Data,
          sizeLabel: formatFileSize(file.size),
        });
      }
    };
    reader.onerror = () => setStudioError('Could not read the selected file.');
    if (isTextLike) {
      reader.readAsText(file);
    } else {
      reader.readAsDataURL(file);
    }
  };

  const handleCopyAndroid = async () => {
    try {
      await navigator.clipboard.writeText(selectedAndroidFile.content);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleDownloadAndroid = () => {
    const blob = new Blob([selectedAndroidFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selectedAndroidFile.path.split('/').pop() || selectedAndroidFile.label;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#050614] text-slate-100">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-sky-400/25 bg-[#050614]/92 px-5 py-3.5 backdrop-blur-md sm:px-8">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="neha-3d-btn inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-sm font-semibold text-sky-100 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>
          <img
            src="/android-icons/ic_launcher_xhdpi.png"
            alt="NEHA AI app icon"
            className="h-10 w-10 rounded-xl border border-fuchsia-400/50 object-cover shadow-[0_4px_0_rgba(15,10,40,0.9),0_8px_18px_rgba(168,85,247,0.45)]"
          />
          <h1 className="font-display neha-title-glow text-lg font-semibold text-white sm:text-xl">
            Settings
          </h1>
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-6 px-5 py-6 sm:px-8 lg:grid-cols-[248px_1fr] lg:gap-10 lg:py-8">
        {/* Navigation rail / scrollable mobile bar */}
        <nav
          aria-label="Settings sections"
          className="neha-scroll flex gap-2.5 overflow-x-auto pb-2.5 lg:flex-col lg:overflow-visible lg:pb-0"
        >
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex min-h-[46px] shrink-0 items-center gap-2.5 rounded-2xl px-4 text-left text-sm font-semibold whitespace-nowrap ${
                  active ? 'neha-3d-btn-accent text-white' : 'neha-3d-btn text-slate-200 hover:text-white'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-sky-300'}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Panel */}
        <section className="neha-neon-panel min-w-0 rounded-2xl p-6 sm:p-8">
          {tab === 'general' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-2xl font-semibold text-slate-50">
                  Gemini AI Brain
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  NEHA connects securely through your server environment using an automatically selected Gemini model. No manual model name is required.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3.5 py-2 sm:grid-cols-3">
                <div className="neha-3d-card rounded-2xl p-4">
                  <div className="text-xs text-slate-400">Connection status</div>
                  <div className="mt-1 text-sm font-semibold text-slate-100">
                    {!healthStatus.checked
                      ? 'Checking…'
                      : healthStatus.configured
                      ? 'Connected'
                      : 'API key missing in Secrets'}
                  </div>
                </div>
                <div className="neha-3d-card rounded-2xl p-4">
                  <div className="text-xs text-slate-400">Active model</div>
                  <div className="font-mono-tabular mt-1 text-sm font-medium text-cyan-300">
                    {healthStatus.model || 'Auto-selected'}
                  </div>
                </div>
                <div className="flex items-center">
                  <button
                    type="button"
                    onClick={onRefreshHealth}
                    className="neha-3d-btn inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold text-sky-100 hover:text-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-cyan-300" />
                    <span>Verify connection</span>
                  </button>
                </div>
              </div>

              <div className="neha-3d-card space-y-3 rounded-2xl p-5 text-sm text-slate-300">
                <p className="leading-relaxed">
                  For security in this web preview, <span className="font-mono-tabular text-cyan-200">GEMINI_API_KEY</span> is read safely from server-side <strong>Settings &gt; Secrets</strong> instead of storing raw API keys in browser inputs.
                </p>
                <p className="text-xs leading-relaxed text-slate-400">
                  For your native Android APK, the copy-paste API key screen (<span className="font-mono-tabular text-sky-200">ApiKeyActivity.java</span> + <span className="font-mono-tabular text-sky-200">activity_api_key.xml</span>) encrypted with Android Keystore is included inside <strong>Android Java Source</strong>.
                </p>
                <div className="flex flex-wrap gap-3 pt-1">
                  <a
                    href="https://aistudio.google.com/app/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="neha-3d-btn-cyan inline-flex min-h-[46px] items-center gap-2 rounded-xl px-5 text-sm font-bold"
                  >
                    <span>Open Google AI Studio API Keys</span>
                    <ExternalLink className="h-4 w-4" />
                  </a>
                  {isNativeAndroid() ? (
                    <button
                      type="button"
                      onClick={openNativeApiKeyScreen}
                      className="neha-3d-btn-accent inline-flex min-h-[46px] items-center gap-2 rounded-xl px-5 text-sm font-semibold"
                    >
                      <span>Enter / Save Gemini API Key</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setTab('android');
                      setSelectedFilePath('app/src/main/java/com/neha/ai/ui/ApiKeyActivity.java');
                    }}
                    className="neha-3d-btn inline-flex min-h-[46px] items-center gap-2 rounded-xl px-4 text-sm font-semibold text-sky-100 hover:text-white"
                  >
                    <span>View APK API Key Source</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'voice' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-2xl font-semibold text-slate-50">
                  Voice &amp; Voice Guardian
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Configure speech language, natural female voice selection, and optional wake-word listening.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="voice-lang" className="block text-xs font-medium text-slate-300">
                    Language
                  </label>
                  <select
                    id="voice-lang"
                    value={voiceSettings.language}
                    onChange={(e) =>
                      onUpdateVoiceSettings({ ...voiceSettings, language: e.target.value })
                    }
                    className="neha-3d-inset mt-1.5 min-h-[46px] w-full rounded-xl px-3.5 text-sm text-slate-100 focus:outline-none"
                  >
                    <option value="auto">Auto-detect (any language)</option>
                    <option value="en-IN">English (India)</option>
                    <option value="en-US">English (US)</option>
                    <option value="hi-IN">Hindi (हिन्दी)</option>
                    <option value="as-IN">Assamese (অসমীয়া)</option>
                    <option value="bn-IN">Bengali (বাংলা)</option>
                    <option value="ta-IN">Tamil (தமிழ்)</option>
                    <option value="te-IN">Telugu (తెలుగు)</option>
                    <option value="mr-IN">Marathi (मराठी)</option>
                    <option value="gu-IN">Gujarati (ગુજરાતી)</option>
                    <option value="pa-IN">Punjabi (ਪੰਜਾਬੀ)</option>
                    <option value="ur-PK">Urdu (اردو)</option>
                    <option value="es-ES">Spanish (Español)</option>
                    <option value="fr-FR">French (Français)</option>
                    <option value="ja-JP">Japanese (日本語)</option>
                    <option value="ko-KR">Korean (한국어)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="voice-pick" className="block text-xs font-medium text-slate-300">
                    Voice profile
                  </label>
                  <select
                    id="voice-pick"
                    value={voiceSettings.voiceURI}
                    onChange={(e) =>
                      onUpdateVoiceSettings({ ...voiceSettings, voiceURI: e.target.value })
                    }
                    className="neha-3d-inset mt-1.5 min-h-[46px] w-full rounded-xl px-3.5 text-sm text-slate-100 focus:outline-none"
                  >
                    <option value="">Automatic female voice</option>
                    {availableVoices
                      .filter(
                        (v, idx, arr) =>
                          arr.findIndex(
                            (other) =>
                              other.voiceURI === v.voiceURI &&
                              other.lang === v.lang &&
                              other.name === v.name
                          ) === idx
                      )
                      .map((v, idx) => (
                        <option key={`${v.voiceURI}-${v.lang}-${idx}`} value={v.voiceURI}>
                          {v.name} ({v.lang})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div className="neha-3d-card rounded-2xl p-4">
                  <div className="flex items-center justify-between text-xs text-slate-200">
                    <label htmlFor="voice-rate" className="font-semibold">Speaking rate</label>
                    <span className="font-mono-tabular font-semibold text-cyan-300">
                      {voiceSettings.speechRate.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    id="voice-rate"
                    type="range"
                    min={0.75}
                    max={1.3}
                    step={0.05}
                    value={voiceSettings.speechRate}
                    onChange={(e) =>
                      onUpdateVoiceSettings({
                        ...voiceSettings,
                        speechRate: Number(e.target.value),
                      })
                    }
                    className="neha-3d-range mt-3.5"
                  />
                </div>

                <div className="neha-3d-card rounded-2xl p-4">
                  <div className="flex items-center justify-between text-xs text-slate-200">
                    <label htmlFor="voice-pitch" className="font-semibold">Voice pitch</label>
                    <span className="font-mono-tabular font-semibold text-cyan-300">
                      {voiceSettings.speechPitch.toFixed(2)}
                    </span>
                  </div>
                  <input
                    id="voice-pitch"
                    type="range"
                    min={0.85}
                    max={1.3}
                    step={0.05}
                    value={voiceSettings.speechPitch}
                    onChange={(e) =>
                      onUpdateVoiceSettings({
                        ...voiceSettings,
                        speechPitch: Number(e.target.value),
                      })
                    }
                    className="neha-3d-range mt-3.5"
                  />
                </div>
              </div>

              <div className="space-y-3 pt-1">
                <div className="neha-3d-card flex min-h-[60px] items-center justify-between gap-4 rounded-2xl px-4 py-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">Speak NEHA responses</div>
                    <div className="text-xs text-slate-400">Read replies aloud using natural speech synthesis.</div>
                  </div>
                  <Toggle3D
                    checked={voiceSettings.autoSpeak}
                    label="Speak NEHA responses"
                    onChange={(checked) =>
                      onUpdateVoiceSettings({ ...voiceSettings, autoSpeak: checked })
                    }
                  />
                </div>

                <div className="neha-3d-card flex min-h-[60px] items-center justify-between gap-4 rounded-2xl px-4 py-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">Continuous conversation mode</div>
                    <div className="text-xs text-slate-400">Automatically resume listening after NEHA finishes speaking.</div>
                  </div>
                  <Toggle3D
                    checked={voiceSettings.continuousMode}
                    label="Continuous conversation mode"
                    onChange={(checked) =>
                      onUpdateVoiceSettings({ ...voiceSettings, continuousMode: checked })
                    }
                  />
                </div>

                <div className="neha-3d-card flex min-h-[60px] items-center justify-between gap-4 rounded-2xl px-4 py-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">Hands-free Wake-Word mode (&ldquo;Neha&rdquo;)</div>
                    <div className="text-xs text-slate-400">
                      Automatically listens while the app is open and wakes whenever you say &ldquo;Neha&rdquo;, &ldquo;Hey Neha&rdquo;, &ldquo;नेहा&rdquo;, or &ldquo;নেহা&rdquo;—no need to tap START.
                    </div>
                  </div>
                  <Toggle3D
                    checked={voiceSettings.voiceGuardian}
                    label="Hands-free Wake-Word mode"
                    onChange={(checked) =>
                      onUpdateVoiceSettings({ ...voiceSettings, voiceGuardian: checked })
                    }
                  />
                </div>

                <div className="neha-3d-card space-y-3 rounded-2xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-white">Owner Voice Filter (Only my voice)</div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {ownerVoiceProfile
                          ? `Enrolled on ${ownerVoiceProfile.enrolledAt} · Avg pitch ~${ownerVoiceProfile.avgPitchHz} Hz`
                          : 'Record 3.5 seconds of your voice to build a local acoustic profile.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={enrolling}
                        onClick={async () => {
                          setEnrollError('');
                          setEnrolling(true);
                          setEnrollPct(0);
                          try {
                            const prof = await enrollOwnerVoice((pct) => setEnrollPct(pct));
                            onSaveOwnerVoiceProfile(prof);
                            onToggleOwnerVoiceOnly(true);
                          } catch (err) {
                            setEnrollError(
                              err instanceof Error ? err.message : 'Voice enrollment failed.'
                            );
                          } finally {
                            setEnrolling(false);
                          }
                        }}
                        className="neha-3d-btn-accent inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
                      >
                        <Mic className="h-3.5 w-3.5" />
                        <span>
                          {enrolling
                            ? `Listening… ${enrollPct}%`
                            : ownerVoiceProfile
                            ? 'Re-enroll voice'
                            : 'Enroll my voice'}
                        </span>
                      </button>

                      {ownerVoiceProfile ? (
                        <button
                          type="button"
                          onClick={() => {
                            onSaveOwnerVoiceProfile(null);
                            onToggleOwnerVoiceOnly(false);
                          }}
                          className="neha-3d-btn-danger inline-flex min-h-[42px] items-center rounded-xl px-3.5 text-xs font-semibold"
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {enrolling ? (
                    <div className="space-y-1">
                      <div className="neha-3d-inset h-2.5 w-full overflow-hidden rounded-full">
                        <div
                          className="h-full bg-gradient-to-r from-fuchsia-400 to-cyan-400 transition-all duration-100"
                          style={{ width: `${enrollPct}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-cyan-200">
                        Speak naturally: &ldquo;Hello Neha, this is my voice. Only listen to me.&rdquo;
                      </p>
                    </div>
                  ) : null}

                  {enrollError ? <p className="text-xs text-rose-400">{enrollError}</p> : null}

                  <div className="flex min-h-[44px] items-center justify-between gap-4 border-t border-sky-400/20 pt-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-200">Listen only to my enrolled voice</div>
                      <div className="text-[11px] text-slate-400">
                        Best-effort acoustic pitch &amp; timbre filter (stored locally, not cryptographic biometric security). Active on desktop browsers that allow parallel audio analysis.
                      </div>
                    </div>
                    <Toggle3D
                      disabled={!ownerVoiceProfile}
                      checked={ownerVoiceOnly && Boolean(ownerVoiceProfile)}
                      label="Listen only to my enrolled voice"
                      onChange={(checked) => onToggleOwnerVoiceOnly(checked)}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'guard' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-2xl font-semibold text-slate-50">
                  Touch Guard &amp; Intruder Alerts
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  When active, any unauthorized touch triggers the alert siren and (with your opt-in below) captures a front-camera photo to review here after unlocking.
                </p>
              </div>

              <div className="neha-3d-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
                <div>
                  <div className="text-sm font-semibold text-slate-100">
                    Current state: {touchGuardActive ? 'Protected' : 'Off'}
                  </div>
                  <div className="mt-1 text-xs text-slate-400">
                    Hold the unlock button for 1.4 seconds to silence any alarm and unlock.
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleTouchGuard(!touchGuardActive)}
                  className={`min-h-[48px] rounded-full px-6 text-sm font-semibold text-white ${
                    touchGuardActive ? 'neha-stop-pill' : 'neha-start-pill'
                  }`}
                >
                  {touchGuardActive ? 'Disable Touch Guard' : 'Activate Touch Guard'}
                </button>
              </div>

              <div className="space-y-3">
                <div className="neha-3d-card flex min-h-[60px] items-center justify-between gap-4 rounded-2xl px-4 py-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">Alert alarm siren on unauthorized touch</div>
                    <div className="text-xs text-slate-400">Plays a loud alternating siren until you press and hold to unlock.</div>
                  </div>
                  <Toggle3D
                    checked={touchGuardSettings.alarmEnabled}
                    label="Alert alarm siren on unauthorized touch"
                    onChange={(checked) =>
                      onUpdateTouchGuardSettings({ ...touchGuardSettings, alarmEnabled: checked })
                    }
                  />
                </div>

                <div className="neha-3d-card flex min-h-[60px] items-center justify-between gap-4 rounded-2xl px-4 py-3">
                  <div>
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-100">
                      <Camera className="h-4 w-4 text-fuchsia-300" />
                      <span>Capture front-camera intruder photo</span>
                    </div>
                    <div className="text-xs text-slate-400">
                      Takes a snapshot locally when someone touches the protected screen and saves it below for your review. Shows an active camera indicator while capturing.
                    </div>
                  </div>
                  <Toggle3D
                    checked={touchGuardSettings.cameraCaptureEnabled}
                    label="Capture front-camera intruder photo"
                    onChange={(checked) =>
                      onUpdateTouchGuardSettings({
                        ...touchGuardSettings,
                        cameraCaptureEnabled: checked,
                      })
                    }
                  />
                </div>
              </div>

              <div className="space-y-3 border-t border-sky-400/20 pt-5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-display text-base font-semibold text-white">
                    Intruder Alert Photos ({intruderCaptures.length})
                  </h3>
                  {intruderCaptures.length > 0 ? (
                    <button
                      type="button"
                      onClick={onClearIntruderCaptures}
                      className="neha-3d-btn-danger rounded-xl px-3 py-1.5 text-xs font-semibold"
                    >
                      Clear all
                    </button>
                  ) : null}
                </div>

                {intruderCaptures.length === 0 ? (
                  <p className="text-sm text-slate-400">
                    No unauthorized touches recorded yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {intruderCaptures.map((cap) => (
                      <article
                        key={cap.id}
                        className="neha-3d-card overflow-hidden rounded-2xl border-rose-500/35"
                      >
                        {cap.photoDataUrl ? (
                          <img
                            src={cap.photoDataUrl}
                            alt={`Intruder alert captured at ${cap.timestamp}`}
                            className="aspect-[4/3] w-full object-cover"
                          />
                        ) : (
                          <div className="flex aspect-[4/3] items-center justify-center bg-slate-900/70 text-xs text-slate-400">
                            No photo captured
                          </div>
                        )}
                        <div className="flex items-start justify-between gap-2 p-3">
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-rose-300">
                              {cap.reason}
                            </div>
                            <div className="font-mono-tabular mt-0.5 text-[11px] text-slate-400">
                              {cap.timestamp}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onDeleteIntruderCapture(cap.id)}
                            aria-label="Delete alert photo"
                            className="neha-3d-btn-danger inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'alarms' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-2xl font-semibold text-slate-50">
                  Alarms &amp; Reminders
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Schedule reminders via voice (for example, &ldquo;Neha, remind me to study in 20 minutes&rdquo;) or add one here.
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const mins = Math.max(1, Number(remMinutes) || 5);
                  if (!remTitle.trim()) return;
                  onAddReminder(remTitle.trim(), remKind, Date.now() + mins * 60 * 1000);
                  setRemTitle('');
                }}
                className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_130px_110px_auto]"
              >
                <input
                  type="text"
                  value={remTitle}
                  onChange={(e) => setRemTitle(e.target.value)}
                  placeholder="Reminder or alarm label"
                  className="neha-3d-inset min-h-[46px] rounded-xl px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
                <select
                  value={remKind}
                  onChange={(e) => setRemKind(e.target.value as 'alarm' | 'reminder')}
                  className="neha-3d-inset min-h-[46px] rounded-xl px-3 text-sm text-slate-100 focus:outline-none"
                >
                  <option value="reminder">Reminder</option>
                  <option value="alarm">Alarm</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={remMinutes}
                  onChange={(e) => setRemMinutes(e.target.value)}
                  aria-label="Minutes from now"
                  className="neha-3d-inset font-mono-tabular min-h-[46px] rounded-xl px-3 text-sm text-slate-100 focus:outline-none"
                />
                <button
                  type="submit"
                  className="neha-3d-btn-cyan inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl px-5 text-sm font-bold"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add</span>
                </button>
              </form>

              <div className="space-y-2.5 pt-2">
                {reminders.length === 0 ? (
                  <p className="py-4 text-sm text-slate-400">No reminders or alarms scheduled yet.</p>
                ) : (
                  reminders.map((r) => (
                    <div key={r.id} className="neha-3d-card flex items-center justify-between gap-4 rounded-2xl px-4 py-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-slate-100">{r.title}</div>
                        <div className="font-mono-tabular mt-0.5 text-xs text-slate-400">
                          {r.kind === 'alarm' ? 'Alarm' : 'Reminder'} ·{' '}
                          {new Date(r.triggerAt).toLocaleString()} ·{' '}
                          {r.triggered ? 'Completed' : 'Scheduled'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteReminder(r.id)}
                        aria-label={`Delete ${r.title}`}
                        className="neha-3d-btn-danger inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'device' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-2xl font-semibold text-slate-50">
                  Device Health &amp; Permissions
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Live readings exposed safely by your browser.
                </p>
              </div>

              {device ? (
                <dl className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div className="neha-3d-card rounded-2xl p-4">
                    <dt className="text-xs text-slate-400">Battery</dt>
                    <dd className="font-mono-tabular mt-1 text-sm font-semibold text-emerald-300">
                      {device.batteryLevel} · {device.charging}
                    </dd>
                  </div>
                  <div className="neha-3d-card rounded-2xl p-4">
                    <dt className="text-xs text-slate-400">Network</dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-100">
                      {device.online ? 'Online' : 'Offline'}
                    </dd>
                  </div>
                  <div className="neha-3d-card rounded-2xl p-4">
                    <dt className="text-xs text-slate-400">RAM</dt>
                    <dd className="font-mono-tabular mt-1 text-sm font-semibold text-cyan-200">
                      {device.memoryGb}
                    </dd>
                  </div>
                  <div className="neha-3d-card rounded-2xl p-4">
                    <dt className="text-xs text-slate-400">Storage</dt>
                    <dd className="font-mono-tabular mt-1 text-sm font-semibold text-cyan-200">
                      {device.storageInfo}
                    </dd>
                  </div>
                  <div className="neha-3d-card rounded-2xl p-4">
                    <dt className="text-xs text-slate-400">Microphone permission</dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-100">
                      {device.micPermission}
                    </dd>
                  </div>
                  <div className="neha-3d-card rounded-2xl p-4">
                    <dt className="text-xs text-slate-400">Viewport &amp; timezone</dt>
                    <dd className="font-mono-tabular mt-1 text-sm font-semibold text-slate-100">
                      {device.screen} · {device.timezone}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-sm text-slate-400">Reading device status…</p>
              )}

              <div className="space-y-3 text-xs leading-relaxed text-slate-400">
                {isNativeAndroid() ? (
                  <div className="flex flex-wrap gap-3 pb-1">
                    <button
                      type="button"
                      onClick={openNativeAccessibilitySettings}
                      className="neha-3d-btn-accent inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-semibold"
                    >
                      <span>Enable Accessibility Service (Apps &amp; WhatsApp)</span>
                    </button>
                    <button
                      type="button"
                      onClick={startNativeVoiceGuardian}
                      className="neha-3d-btn inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-sky-100"
                    >
                      <span>Start Background Voice Guardian</span>
                    </button>
                  </div>
                ) : null}
                <p>
                  <strong className="text-slate-200">Native Android controls &amp; Accessibility:</strong>{' '}
                  Browsers cannot control system flashlight, cellular calls, WhatsApp UI, or AccessibilityService gestures directly. Full Java implementations for <span className="font-mono-tabular text-cyan-200">NehaAccessibilityService</span>, <span className="font-mono-tabular text-cyan-200">VoiceGuardianService</span>, and <span className="font-mono-tabular text-cyan-200">DeviceHealthHelper</span> are ready inside the <strong>Android Java Source</strong> tab.
                </p>
              </div>
            </div>
          )}

          {tab === 'studio' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-2xl font-semibold text-slate-50">
                  Files &amp; Multimodal Analysis
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Upload a document, screenshot, image, audio clip, CSV, JSON, XML, or source file and ask NEHA to summarize, translate, explain, or review it.
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,audio/*,application/pdf,.txt,.md,.csv,.json,.xml,.java,.py,.js,.ts,.html,.css,.sql,.php,.rs,.go,.cpp,.c,.kt,.gradle"
                onChange={handleFileChange}
                className="hidden"
              />

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="neha-3d-btn inline-flex min-h-[46px] items-center gap-2 rounded-xl px-5 text-sm font-semibold text-sky-100 hover:text-white"
                >
                  <FileUp className="h-4 w-4 text-cyan-300" />
                  <span>Choose file</span>
                </button>
                {attachment ? (
                  <span className="text-xs text-cyan-300">
                    {attachment.name} · {attachment.sizeLabel}
                  </span>
                ) : (
                  <span className="text-xs text-slate-500">Max 7 MB</span>
                )}
              </div>

              {studioError ? <p className="text-xs text-rose-400">{studioError}</p> : null}

              <div>
                <label htmlFor="studio-prompt" className="block text-xs font-medium text-slate-300">
                  Instruction for NEHA
                </label>
                <textarea
                  id="studio-prompt"
                  rows={3}
                  value={studioPrompt}
                  onChange={(e) => setStudioPrompt(e.target.value)}
                  className="neha-3d-inset mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <button
                type="button"
                disabled={!attachment || !studioPrompt.trim()}
                onClick={() => {
                  if (!attachment) return;
                  onAnalyzeAttachment(studioPrompt.trim(), attachment);
                  setAttachment(null);
                  onBack();
                }}
                className="neha-3d-btn-cyan min-h-[48px] rounded-xl px-6 text-sm font-bold"
              >
                Analyze with NEHA
              </button>
            </div>
          )}

          {tab === 'memory' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-2xl font-semibold text-slate-50">
                  Memory &amp; Privacy
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Memories are stored locally on this device only when you save or approve them. NEHA never silently records audio or stores sensitive personal data without permission.
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newMemory.trim()) return;
                  onAddMemory(newMemory.trim());
                  setNewMemory('');
                }}
                className="flex flex-col gap-3 sm:flex-row"
              >
                <input
                  type="text"
                  value={newMemory}
                  onChange={(e) => setNewMemory(e.target.value)}
                  placeholder="Add a preference or fact for NEHA to remember"
                  className="neha-3d-inset min-h-[46px] flex-1 rounded-xl px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="neha-3d-btn-cyan inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl px-5 text-sm font-bold"
                >
                  <Plus className="h-4 w-4" />
                  <span>Save</span>
                </button>
              </form>

              <div className="space-y-2.5 pt-2">
                {memories.length === 0 ? (
                  <p className="py-4 text-sm text-slate-400">No saved memories yet.</p>
                ) : (
                  memories.map((m) => (
                    <div key={m.id} className="neha-3d-card flex items-center justify-between gap-4 rounded-2xl px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-sm text-slate-100">{m.text}</p>
                        <p className="font-mono-tabular mt-0.5 text-xs text-slate-500">{m.createdAt}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteMemory(m.id)}
                        aria-label="Delete memory"
                        className="neha-3d-btn-danger inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="border-t border-sky-400/20 pt-4">
                <button
                  type="button"
                  onClick={onClearTranscript}
                  className="neha-3d-btn-danger min-h-[46px] rounded-xl px-5 text-sm font-semibold"
                >
                  Clear conversation transcript
                </button>
              </div>
            </div>
          )}

          {tab === 'profile' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-2xl font-semibold text-slate-50">
                  Profile &amp; Account
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Signed in as {profile.authMethod === 'guest' ? 'Guest' : profile.email || 'Google local profile'}.
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onSaveProfile({
                    ...profile,
                    name: pName.trim(),
                    gender: pGender.trim(),
                    caste: pCaste.trim(),
                    age: pAge.trim(),
                    profileCompleted: true,
                  });
                  setProfileSaved(true);
                  setTimeout(() => setProfileSaved(false), 2000);
                }}
                className="space-y-4"
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="edit-name" className="block text-xs font-medium text-slate-300">
                      Name
                    </label>
                    <input
                      id="edit-name"
                      type="text"
                      value={pName}
                      onChange={(e) => setPName(e.target.value)}
                      className="neha-3d-inset mt-1.5 min-h-[46px] w-full rounded-xl px-3.5 text-sm text-slate-100 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-gender" className="block text-xs font-medium text-slate-300">
                      Gender
                    </label>
                    <select
                      id="edit-gender"
                      value={pGender}
                      onChange={(e) => setPGender(e.target.value)}
                      className="neha-3d-inset mt-1.5 min-h-[46px] w-full rounded-xl px-3.5 text-sm text-slate-100 focus:outline-none"
                    >
                      <option value="">Prefer not to say</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Non-binary">Non-binary</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edit-caste" className="block text-xs font-medium text-slate-300">
                      Caste
                    </label>
                    <input
                      id="edit-caste"
                      type="text"
                      value={pCaste}
                      onChange={(e) => setPCaste(e.target.value)}
                      className="neha-3d-inset mt-1.5 min-h-[46px] w-full rounded-xl px-3.5 text-sm text-slate-100 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-age" className="block text-xs font-medium text-slate-300">
                      Age
                    </label>
                    <input
                      id="edit-age"
                      type="number"
                      min={1}
                      max={120}
                      value={pAge}
                      onChange={(e) => setPAge(e.target.value)}
                      className="neha-3d-inset font-mono-tabular mt-1.5 min-h-[46px] w-full rounded-xl px-3.5 text-sm text-slate-100 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="submit"
                    className="neha-3d-btn-cyan inline-flex min-h-[46px] items-center gap-2 rounded-xl px-5 text-sm font-bold"
                  >
                    {profileSaved ? <Check className="h-4 w-4" /> : null}
                    <span>{profileSaved ? 'Saved' : 'Save profile'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onLogout}
                    className="neha-3d-btn-danger inline-flex min-h-[46px] items-center gap-2 rounded-xl px-5 text-sm font-semibold"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Logout</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {tab === 'android' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-2xl font-semibold text-slate-50">
                  Native Android Java Source Pack
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Java, Android SDK, XML layouts, and Gradle only — no Kotlin, no WebView, ready to place in an Android Studio project.
                </p>
              </div>

              {/* APK Launcher Icon Pack */}
              <div className="flex flex-col gap-5 border-y border-sky-400/20 py-5 sm:flex-row sm:items-center">
                <div className="flex shrink-0 items-center gap-3">
                  <img
                    src="/assets/aistudio/NEHA_AI_App_Icon_318509d5.png"
                    alt="NEHA AI APK square launcher icon"
                    className="h-20 w-20 rounded-2xl border border-fuchsia-400/50 object-cover shadow-[0_0_20px_rgba(168,85,247,0.45)]"
                  />
                  <img
                    src="/android-icons/ic_launcher_round_xxxhdpi.png"
                    alt="NEHA AI APK round launcher icon"
                    className="h-20 w-20 rounded-full border border-sky-400/50 object-cover shadow-[0_0_20px_rgba(56,189,248,0.4)]"
                  />
                </div>

                <div className="min-w-0 flex-1 space-y-2.5">
                  <div>
                    <h3 className="text-sm font-semibold text-white">APK Launcher Icon Pack</h3>
                    <p className="text-xs text-slate-400">
                      Also set as the web app favicon and install icon. Download and place each file in <span className="font-mono-tabular text-sky-200">app/src/main/res/mipmap-*/ic_launcher.png</span>.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { label: 'mdpi 48px', href: '/android-icons/ic_launcher_mdpi.png', file: 'ic_launcher_mdpi.png' },
                      { label: 'hdpi 72px', href: '/android-icons/ic_launcher_hdpi.png', file: 'ic_launcher_hdpi.png' },
                      { label: 'xhdpi 96px', href: '/android-icons/ic_launcher_xhdpi.png', file: 'ic_launcher_xhdpi.png' },
                      { label: 'xxhdpi 144px', href: '/android-icons/ic_launcher_xxhdpi.png', file: 'ic_launcher_xxhdpi.png' },
                      { label: 'xxxhdpi 192px', href: '/android-icons/ic_launcher_xxxhdpi.png', file: 'ic_launcher_xxxhdpi.png' },
                      { label: 'Round 192px', href: '/android-icons/ic_launcher_round_xxxhdpi.png', file: 'ic_launcher_round.png' },
                      { label: 'Play Store 512px', href: '/android-icons/playstore_512.png', file: 'playstore_512.png' },
                    ].map((icon) => (
                      <a
                        key={icon.file}
                        href={icon.href}
                        download={icon.file}
                        className="neha-3d-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-sky-100 hover:text-white"
                      >
                        <Download className="h-3.5 w-3.5 text-cyan-300" />
                        <span>{icon.label}</span>
                      </a>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[248px_1fr]">
                <div className="neha-scroll flex gap-2 overflow-x-auto pb-2 lg:max-h-[460px] lg:flex-col lg:overflow-y-auto lg:pb-0">
                  {ANDROID_SOURCE_FILES.map((file) => {
                    const selected = file.path === selectedAndroidFile.path;
                    return (
                      <button
                        key={file.path}
                        type="button"
                        onClick={() => {
                          setSelectedFilePath(file.path);
                          setCopiedCode(false);
                        }}
                        className={`shrink-0 rounded-xl px-3.5 py-2.5 text-left ${
                          selected
                            ? 'neha-3d-btn-accent text-white'
                            : 'neha-3d-btn text-slate-300 hover:text-white'
                        }`}
                      >
                        <div className="font-mono-tabular text-xs font-semibold whitespace-nowrap">
                          {file.label}
                        </div>
                        <div className={`mt-0.5 text-[11px] ${selected ? 'text-sky-100/90' : 'text-slate-400'}`}>
                          {file.phase}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="neha-3d-card min-w-0 overflow-hidden rounded-2xl">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/20 bg-[#070B1F]/75 px-4 py-3">
                    <div className="min-w-0">
                      <div className="font-mono-tabular truncate text-xs font-semibold text-cyan-200">
                        {selectedAndroidFile.path}
                      </div>
                      <div className="truncate text-[11px] text-slate-400">
                        {selectedAndroidFile.description}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyAndroid}
                        className="neha-3d-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-slate-100"
                      >
                        {copiedCode ? <Check className="h-3.5 w-3.5 text-cyan-300" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadAndroid}
                        className="neha-3d-btn-cyan inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>
                  <pre className="neha-scroll max-h-[400px] overflow-auto bg-[#040714] p-4 font-mono-tabular text-xs leading-relaxed text-slate-200">
                    <code>{selectedAndroidFile.content}</code>
                  </pre>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
