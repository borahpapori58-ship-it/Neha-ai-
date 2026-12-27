import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, ExternalLink, ShieldAlert, X } from 'lucide-react';
import { LoginScreen } from './components/LoginScreen';
import { ProfileSetupScreen } from './components/ProfileSetupScreen';
import { MainAssistantScreen } from './components/MainAssistantScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { MediaStudioScreen } from './components/MediaStudioScreen';
import { LocalLlmManagerScreen } from './components/LocalLlmManagerScreen';
import { NehaChatScreen } from './components/NehaChatScreen';
import { TopicExplainScreen } from './components/TopicExplainScreen';
import { TouchGuardOverlay } from './components/TouchGuardOverlay';
import { CameraModal } from './components/CameraModal';
import {
  formatShortTime,
  loadAiMode,
  loadAuthorizedVoices,
  loadIntruderCaptures,
  loadMemories,
  loadMessages,
  loadOfflineModelId,
  loadOwnerVoiceOnly,
  loadOwnerVoiceProfile,
  loadProfile,
  loadReminders,
  loadTouchGuard,
  loadTouchGuardSettings,
  loadVoicePolicy,
  loadVoiceSettings,
  makeId,
  saveAiMode,
  saveAuthorizedVoices,
  saveCustomAvatarMeta,
  saveIntruderCaptures,
  saveMemories,
  saveMessages,
  saveOfflineModelId,
  saveOwnerVoiceOnly,
  saveOwnerVoiceProfile,
  saveProfile,
  saveReminders,
  saveTouchGuard,
  saveTouchGuardSettings,
  saveVoicePolicy,
  saveVoiceSettings,
} from './utils/storage';
import { loadCustomAvatar, saveCustomAvatar } from './utils/mediaLibrary';
import { readDeviceHealth } from './utils/deviceHealth';
import {
  cleanTextForSpeech,
  detectTextLanguage,
  extractLeadingSentence,
  pickPreferredFemaleVoice,
  playSoftChime,
  splitTextForFastTts,
} from './utils/audioChime';
import { extractVoiceFeatures, verifyUtteranceSamples, type LiveVoiceSample } from './utils/ownerVoice';
import {
  applyThemeToDocument,
  loadThemeConfig,
  saveThemeConfig,
  type ThemeConfig,
} from './utils/themeStore';
import { installGlobalIssueListeners, logIssue } from './utils/issueLogger';
import {
  detectInlineChatMediaIntent,
  runInlineChatMediaTask,
  type InlineChatMediaTask,
} from './utils/inlineChatMedia';
import {
  matchLocalCommand,
  sanitizeActionUrl,
  sanitizePhoneDigits,
} from './utils/commandRouter';
import {
  detectEmotionTone,
  extractNehaTone,
  getToneFallbackPitchRate,
  stripNehaControlTags,
} from './utils/emotionTone';
import {
  fetchWeatherByCoords,
  loadCachedWeather,
  loadSavedWeatherCity,
  searchAndFetchWeather,
} from './utils/weather';
import {
  autoExtractMemoryFromMessage,
  findMatchingMemoryIds,
  runSpecializedOfflineTask,
} from './utils/offlineBrain';
import {
  callNativeChat,
  callNativeTranscribe,
  callNativeTts,
  hasNativeApiKey,
  isNativeAccessibilityEnabled,
  isNativeAndroid,
  launchNativeApp,
  openNativeAccessibilitySettings,
  openPlayStoreApp,
  performNativeGesture,
  playNativeAudio,
  setNativeTorch,
  speakNativeTts,
  stopNativeAudio,
  uninstallNativeApp,
} from './utils/nativeBridge';
import type {
  ActionLink,
  AiOperatingMode,
  AppScreen,
  AuthMethod,
  AuthorizedVoiceProfile,
  CustomAvatarConfig,
  FileAttachmentPayload,
  IntruderCapture,
  MediaStudioSection,
  MemoryItem,
  NehaAction,
  NehaTone,
  OrbState,
  OwnerVoiceProfile,
  ReminderItem,
  SettingsTab,
  TouchGuardSettings,
  TranscriptMessage,
  UserProfile,
  VoiceIdentityPolicy,
  VoiceSettings,
  WeatherSnapshot,
} from './types';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function canUseMediaRecorder(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c;
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read audio clip'));
    reader.readAsDataURL(blob);
  });
}

function resolveRecognitionLang(pref: string): string {
  if (pref && pref !== 'auto') return pref;
  const nav = (typeof navigator !== 'undefined' ? navigator.language : '') || '';
  if (!nav || /^en(-us)?$/i.test(nav)) {
    return 'en-IN';
  }
  return nav;
}

function extractNehaActions(fullText: string): {
  cleanText: string;
  actions: NehaAction[];
  tone: NehaTone | null;
} {
  const actions: NehaAction[] = [];
  const regex = /\[\[NEHA_ACTION:([\s\S]*?)\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(fullText)) !== null) {
    try {
      const parsed = JSON.parse(match[1]) as NehaAction;
      if (parsed && typeof parsed.type === 'string') {
        actions.push(parsed);
      }
    } catch {
      // Ignore malformed action tag safely
    }
  }
  const { cleanText, tone } = extractNehaTone(fullText);
  return { cleanText, actions, tone };
}

interface ToastState {
  id: string;
  title: string;
  body: string;
  linkUrl?: string;
  linkLabel?: string;
}

interface PendingPermissionState {
  title: string;
  body: string;
  action: NehaAction;
}

export default function App() {
  const [profile, setProfile] = useState<UserProfile | null>(() => loadProfile());
  const [screen, setScreen] = useState<AppScreen>(() => {
    const stored = loadProfile();
    if (!stored) return 'login';
    return stored.profileCompleted ? 'main' : 'profile';
  });
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [chatInitialModel, setChatInitialModel] = useState<string | undefined>(undefined);

  const [messages, setMessages] = useState<TranscriptMessage[]>(() => loadMessages());
  const [memories, setMemories] = useState<MemoryItem[]>(() => loadMemories());
  const [reminders, setReminders] = useState<ReminderItem[]>(() => loadReminders());
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(() => loadVoiceSettings());
  const [touchGuardActive, setTouchGuardActive] = useState<boolean>(() => loadTouchGuard());
  const [touchGuardSettings, setTouchGuardSettings] = useState<TouchGuardSettings>(() =>
    loadTouchGuardSettings()
  );
  const [intruderCaptures, setIntruderCaptures] = useState<IntruderCapture[]>(() =>
    loadIntruderCaptures()
  );
  const [ownerVoiceProfile, setOwnerVoiceProfile] = useState<OwnerVoiceProfile | null>(() =>
    loadOwnerVoiceProfile()
  );
  const [authorizedVoices, setAuthorizedVoices] = useState<AuthorizedVoiceProfile[]>(() =>
    loadAuthorizedVoices()
  );
  const [voicePolicy, setVoicePolicy] = useState<VoiceIdentityPolicy>(() => loadVoicePolicy());
  const [ownerVoiceOnly, setOwnerVoiceOnly] = useState<boolean>(() => loadOwnerVoiceOnly());
  const [aiMode, setAiMode] = useState<AiOperatingMode>(() => loadAiMode());
  const [offlineModelId, setOfflineModelId] = useState<string>(() => loadOfflineModelId());
  const [customAvatar, setCustomAvatar] = useState<CustomAvatarConfig>({ kind: 'default' });
  const [themeConfig, setThemeConfig] = useState<ThemeConfig>(() => loadThemeConfig());
  const [mediaSection, setMediaSection] = useState<MediaStudioSection>('image_gen');
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);

  const [healthStatus, setHealthStatus] = useState<{
    checked: boolean;
    configured: boolean;
    model: string;
  }>({ checked: false, configured: false, model: 'gemini-3.5-flash-lite' });

  const [isActive, setIsActive] = useState(false);
  const [orbState, setOrbState] = useState<OrbState>('idle');
  const [statusText, setStatusText] = useState('Ready');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pendingPermission, setPendingPermission] = useState<PendingPermissionState | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('environment');
  const [torchOn, setTorchOn] = useState(false);
  const [weather, setWeather] = useState<WeatherSnapshot | null>(() => loadCachedWeather());
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  const speechSupported = Boolean(getSpeechRecognitionCtor()) || canUseMediaRecorder();

  // Refs to avoid stale closures in speech/stream callbacks
  const isActiveRef = useRef(isActive);
  const voiceSettingsRef = useRef(voiceSettings);
  const profileRef = useRef(profile);
  const memoriesRef = useRef(memories);
  const messagesRef = useRef(messages);
  const voicesRef = useRef(availableVoices);
  const ownerVoiceProfileRef = useRef(ownerVoiceProfile);
  const authorizedVoicesRef = useRef(authorizedVoices);
  const voicePolicyRef = useRef(voicePolicy);
  const ownerVoiceOnlyRef = useRef(ownerVoiceOnly);
  const touchGuardActiveRef = useRef(touchGuardActive);
  const weatherRef = useRef(weather);
  const wakeActiveRef = useRef(false);
  const voiceSamplesRef = useRef<LiveVoiceSample[]>([]);
  const matchedSpeakerRef = useRef<string>('');
  const userStoppedManuallyRef = useRef(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recorderStreamRef = useRef<MediaStream | null>(null);
  const recorderAudioCtxRef = useRef<AudioContext | null>(null);
  const recorderRafRef = useRef<number | null>(null);
  const recorderSeqRef = useRef(0);
  const preferFallbackSttRef = useRef(false);
  const sttFallbackTriedRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const torchStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const isBusyProcessingRef = useRef(false);
  const restartTimerRef = useRef<number | null>(null);
  const sessionTokenRef = useRef(0);
  const isMobileRef = useRef(
    typeof navigator !== 'undefined' && /android|iphone|ipad|ipod/i.test(navigator.userAgent)
  );

  useEffect(() => {
    isActiveRef.current = isActive;
  }, [isActive]);

  useEffect(() => {
    voiceSettingsRef.current = voiceSettings;
    saveVoiceSettings(voiceSettings);
  }, [voiceSettings]);

  useEffect(() => {
    profileRef.current = profile;
    saveProfile(profile);
  }, [profile]);

  useEffect(() => {
    memoriesRef.current = memories;
    saveMemories(memories);
  }, [memories]);

  useEffect(() => {
    messagesRef.current = messages;
    saveMessages(messages);
  }, [messages]);

  useEffect(() => {
    saveReminders(reminders);
  }, [reminders]);

  useEffect(() => {
    touchGuardActiveRef.current = touchGuardActive;
    saveTouchGuard(touchGuardActive);
  }, [touchGuardActive]);

  useEffect(() => {
    saveTouchGuardSettings(touchGuardSettings);
  }, [touchGuardSettings]);

  useEffect(() => {
    saveIntruderCaptures(intruderCaptures);
  }, [intruderCaptures]);

  useEffect(() => {
    ownerVoiceProfileRef.current = ownerVoiceProfile;
    saveOwnerVoiceProfile(ownerVoiceProfile);
  }, [ownerVoiceProfile]);

  useEffect(() => {
    installGlobalIssueListeners();
    applyThemeToDocument(themeConfig);
  }, [themeConfig]);

  useEffect(() => {
    authorizedVoicesRef.current = authorizedVoices;
    saveAuthorizedVoices(authorizedVoices);
    const primary =
      authorizedVoices.find((p) => p.role === 'owner' && p.enabled) ||
      authorizedVoices.find((p) => p.enabled) ||
      null;
    setOwnerVoiceProfile(
      primary
        ? {
            enrolledAt: primary.enrolledAt,
            avgPitchHz: primary.avgPitchHz,
            spectralCentroid: primary.spectralCentroid,
            rolloff85Hz: primary.rolloff85Hz,
            flatness: primary.flatness,
            pitchStdHz: primary.pitchStdHz,
            version: primary.version,
            zcr: primary.zcr,
            bands: primary.bands,
            sampleDurationSec: primary.sampleDurationSec,
            samplesCount: primary.samplesCount,
          }
        : null
    );
  }, [authorizedVoices]);

  useEffect(() => {
    voicePolicyRef.current = voicePolicy;
    saveVoicePolicy(voicePolicy);
  }, [voicePolicy]);

  useEffect(() => {
    saveAiMode(aiMode);
  }, [aiMode]);

  useEffect(() => {
    saveOfflineModelId(offlineModelId);
  }, [offlineModelId]);

  useEffect(() => {
    void loadCustomAvatar().then((cfg) => {
      if (cfg.kind !== 'default' && cfg.dataUrl) setCustomAvatar(cfg);
    });
  }, []);

  useEffect(() => {
    ownerVoiceOnlyRef.current = ownerVoiceOnly;
    saveOwnerVoiceOnly(ownerVoiceOnly);
  }, [ownerVoiceOnly]);

  useEffect(() => {
    voicesRef.current = availableVoices;
  }, [availableVoices]);

  const showToast = useCallback((next: Omit<ToastState, 'id'>) => {
    setToast({ id: makeId('toast'), ...next });
  }, []);

  const refreshHealth = useCallback(async () => {
    if (isNativeAndroid()) {
      setHealthStatus({
        checked: true,
        configured: hasNativeApiKey(),
        model: 'gemini-3.5-flash-lite',
      });
      return;
    }
    try {
      const res = await fetch('/api/health');
      const data = (await res.json()) as { configured?: boolean; model?: string };
      setHealthStatus({
        checked: true,
        configured: Boolean(data.configured),
        model: data.model || 'gemini-3.5-flash-lite',
      });
    } catch {
      setHealthStatus({ checked: true, configured: false, model: 'gemini-3.5-flash-lite' });
    }
  }, []);

  useEffect(() => {
    if (!isNativeAndroid()) return;
    const onResume = () => {
      void refreshHealth();
    };
    window.addEventListener('neha-native-resume', onResume);
    return () => window.removeEventListener('neha-native-resume', onResume);
  }, [refreshHealth]);

  useEffect(() => {
    window.__nehaNativeBackPressed = () => {
      if (pendingPermission) {
        setPendingPermission(null);
        return true;
      }
      if (cameraOpen) {
        setCameraOpen(false);
        return true;
      }
      if (screen === 'settings') {
        setScreen('main');
        return true;
      }
      return false;
    };
    return () => {
      delete window.__nehaNativeBackPressed;
    };
  }, [cameraOpen, pendingPermission, screen]);

  useEffect(() => {
    weatherRef.current = weather;
  }, [weather]);

  const refreshWeather = useCallback(async () => {
    setWeatherLoading(true);
    setWeatherError(null);
    const savedCity = loadSavedWeatherCity();
    if (savedCity) {
      try {
        const snap = await fetchWeatherByCoords(savedCity.lat, savedCity.lon, savedCity.name);
        setWeather(snap);
      } catch {
        setWeatherError('Could not update weather. Tap Retry.');
      } finally {
        setWeatherLoading(false);
      }
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          try {
            const snap = await fetchWeatherByCoords(pos.coords.latitude, pos.coords.longitude);
            setWeather(snap);
          } catch {
            setWeatherError('Could not fetch weather. Try Set City.');
          } finally {
            setWeatherLoading(false);
          }
        },
        () => {
          setWeatherError('Tap Set City to view live weather.');
          setWeatherLoading(false);
        },
        { enableHighAccuracy: false, timeout: 7000, maximumAge: 600000 }
      );
    } else {
      setWeatherError('Tap Set City to view live weather.');
      setWeatherLoading(false);
    }
  }, []);

  const handleSearchWeatherCity = useCallback(async (cityQuery: string) => {
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const snap = await searchAndFetchWeather(cityQuery);
      setWeather(snap);
    } catch (err) {
      setWeatherError(err instanceof Error ? err.message : 'City not found.');
    } finally {
      setWeatherLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshHealth();
    void refreshWeather();
  }, [refreshHealth, refreshWeather]);

  // Load available SpeechSynthesis voices
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const syncVoices = () => {
      setAvailableVoices(window.speechSynthesis.getVoices());
    };
    syncVoices();
    window.speechSynthesis.onvoiceschanged = syncVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  // Poll reminders & alarms
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setReminders((prev) => {
        let changed = false;
        const next = prev.map((r) => {
          if (!r.triggered && r.triggerAt <= now) {
            changed = true;
            playSoftChime();
            showToast({
              title: r.kind === 'alarm' ? 'Alarm' : 'Reminder',
              body: r.title,
            });
            if (voiceSettingsRef.current.autoSpeak) {
              const alarmText = `${r.kind === 'alarm' ? 'Alarm' : 'Reminder'}: ${r.title}`;
              if (isNativeAndroid()) {
                void speakNativeTts(
                  alarmText,
                  voiceSettingsRef.current.language,
                  voiceSettingsRef.current.speechRate,
                  voiceSettingsRef.current.speechPitch
                );
              } else if ('speechSynthesis' in window) {
                const utt = new SpeechSynthesisUtterance(alarmText);
                const voice = pickPreferredFemaleVoice(
                  voicesRef.current,
                  voiceSettingsRef.current.voiceURI,
                  voiceSettingsRef.current.language
                );
                if (voice) utt.voice = voice;
                utt.rate = voiceSettingsRef.current.speechRate;
                utt.pitch = voiceSettingsRef.current.speechPitch;
                window.speechSynthesis.speak(utt);
              }
            }
            return { ...r, triggered: true };
          }
          return r;
        });
        return changed ? next : prev;
      });
    }, 4000);
    return () => window.clearInterval(id);
  }, [showToast]);

  const stopMicMeter = useCallback(() => {
    if (meterRafRef.current !== null) {
      window.cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const startMicMeter = useCallback(async (token: number): Promise<void> => {
    // Avoid dual-opening mic hardware alongside SpeechRecognition on mobile devices,
    // which triggers false "not-allowed" / "audio-capture" lock errors.
    if (isMobileRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) return;
    if (micStreamRef.current) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (token !== sessionTokenRef.current || !isActiveRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      micStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048; // 2048 FFT for crisp 20-band vocal-tract formant extraction
        source.connect(analyser);
        const freqData = new Uint8Array(analyser.frequencyBinCount);
        const timeData = new Float32Array(analyser.fftSize);

        const tick = () => {
          if (token !== sessionTokenRef.current || !isActiveRef.current) return;
          analyser.getByteFrequencyData(freqData);
          let sum = 0;
          for (let i = 0; i < freqData.length; i++) sum += freqData[i];
          const avg = sum / freqData.length / 255;
          setAudioLevel(Math.min(1, avg * 2.8));

          // Strict real-time language-independent multi-speaker frame capture
          const hasEnabledProfiles = authorizedVoicesRef.current.some((p) => p.enabled);
          if (ownerVoiceOnlyRef.current && hasEnabledProfiles && !isBusyProcessingRef.current) {
            analyser.getFloatTimeDomainData(timeData);
            const feat = extractVoiceFeatures(timeData, freqData, ctx.sampleRate);
            if (feat) {
              voiceSamplesRef.current.push(feat);
              if (voiceSamplesRef.current.length > 90) voiceSamplesRef.current.shift();
            }
          }

          meterRafRef.current = window.requestAnimationFrame(tick);
        };
        meterRafRef.current = window.requestAnimationFrame(tick);
      }
    } catch {
      // Visualizer is strictly optional — never abort SpeechRecognition if getUserMedia fails.
    }
  }, []);

  const appendMessage = useCallback((msg: Omit<TranscriptMessage, 'id' | 'timestamp'>) => {
    const item: TranscriptMessage = {
      id: makeId(msg.role),
      timestamp: formatShortTime(),
      ...msg,
    };
    setMessages((prev) => [...prev, item]);
    return item.id;
  }, []);

  const stopRecorderOnly = useCallback(() => {
    recorderSeqRef.current += 1;
    if (recorderRafRef.current !== null) {
      window.cancelAnimationFrame(recorderRafRef.current);
      recorderRafRef.current = null;
    }
    if (recorderRef.current) {
      try {
        if (recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      recorderRef.current = null;
    }
    if (recorderStreamRef.current) {
      recorderStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      recorderStreamRef.current = null;
    }
    if (recorderAudioCtxRef.current) {
      recorderAudioCtxRef.current.close().catch(() => {});
      recorderAudioCtxRef.current = null;
    }
  }, []);

  const stopAll = useCallback(() => {
    sessionTokenRef.current += 1;
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    stopRecorderOnly();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onerror = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
        activeAudioRef.current.src = '';
      } catch {
        // ignore
      }
      activeAudioRef.current = null;
    }
    if (isNativeAndroid()) {
      stopNativeAudio();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    stopMicMeter();
    voiceSamplesRef.current = [];
    matchedSpeakerRef.current = '';
    isBusyProcessingRef.current = false;
    setIsActive(false);
    setInterimTranscript('');
    setOrbState('idle');
    setStatusText('Ready');
  }, [stopMicMeter, stopRecorderOnly]);

  useEffect(() => {
    return () => {
      stopAll();
    };
  }, [stopAll]);

  const turnOffFlashlight = useCallback(() => {
    if (torchStreamRef.current) {
      torchStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      torchStreamRef.current = null;
    }
    setTorchOn(false);
  }, []);

  useEffect(() => {
    return () => {
      turnOffFlashlight();
    };
  }, [turnOffFlashlight]);

  const toggleFlashlight = useCallback(
    async (enable: boolean) => {
      if (isNativeAndroid()) {
        const ok = setNativeTorch(enable);
        setTorchOn(enable && ok);
        showToast({
          title: enable ? (ok ? 'Flashlight ON' : 'Flashlight unavailable') : 'Flashlight OFF',
          body: enable
            ? ok
              ? 'Tap "Torch ON" to turn it off anytime.'
              : 'Could not toggle rear torch on this device.'
            : 'Flashlight turned off.',
        });
        return;
      }
      if (!enable) {
        turnOffFlashlight();
        showToast({ title: 'Flashlight', body: 'Flashlight turned off.' });
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        showToast({
          title: 'Flashlight unavailable',
          body: 'Your browser does not allow torch hardware access here.',
        });
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        const track = stream.getVideoTracks()[0];
        const caps = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
        if (!track || !caps.torch) {
          stream.getTracks().forEach((t) => t.stop());
          showToast({
            title: 'Flashlight not supported',
            body: 'Direct rear torch control is not supported by this browser/device. Use the native Android app for hardware torch.',
          });
          return;
        }
        await track.applyConstraints({
          advanced: [{ torch: true } as MediaTrackConstraintSet],
        });
        torchStreamRef.current = stream;
        setTorchOn(true);
        showToast({ title: 'Flashlight ON', body: 'Tap "Torch ON" to turn it off anytime.' });
      } catch {
        showToast({
          title: 'Flashlight unavailable',
          body: 'Camera permission is needed to activate the rear torch.',
        });
      }
    },
    [showToast, turnOffFlashlight]
  );

  const takeScreenshot = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      showToast({
        title: 'Screenshot unavailable',
        body: 'Screen capture is not supported in this browser. Use your device screenshot button on mobile.',
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((resolve) => window.setTimeout(resolve, 180));
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = `neha-screenshot-${Date.now()}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        showToast({
          title: 'Screenshot saved',
          body: 'Your screen capture has been downloaded as a PNG image.',
        });
      }
      stream.getTracks().forEach((t) => t.stop());
    } catch {
      showToast({
        title: 'Screenshot cancelled',
        body: 'Screen capture permission was cancelled or blocked by this frame.',
      });
    }
  }, [showToast]);

  const executeAction = useCallback(
    (action: NehaAction): ActionLink | undefined => {
      switch (action.type) {
        case 'add_reminder': {
          const title = (action.title || 'Reminder').trim().slice(0, 140);
          const kind = action.kind === 'alarm' ? 'alarm' : 'reminder';
          let triggerAt = Date.now() + 5 * 60 * 1000;
          if (action.triggerAtIso) {
            const parsed = Date.parse(action.triggerAtIso);
            if (!Number.isNaN(parsed) && parsed > Date.now()) {
              triggerAt = parsed;
            }
          } else if (typeof action.delaySeconds === 'number' && action.delaySeconds > 0) {
            triggerAt = Date.now() + Math.min(action.delaySeconds, 86400 * 7) * 1000;
          }
          setReminders((prev) => [
            {
              id: makeId('rem'),
              title,
              kind,
              triggerAt,
              triggered: false,
              createdAt: Date.now(),
            },
            ...prev,
          ]);
          showToast({
            title: `${kind === 'alarm' ? 'Alarm' : 'Reminder'} scheduled`,
            body: `${title} · ${new Date(triggerAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}`,
          });
          return undefined;
        }
        case 'touch_guard': {
          const enabled = Boolean(action.enabled);
          setTouchGuardActive(enabled);
          showToast({
            title: 'Touch Guard',
            body: enabled ? 'Protection activated.' : 'Protection disabled.',
          });
          return undefined;
        }
        case 'toggle_voice_guardian': {
          const enabled = Boolean(action.enabled);
          setVoiceSettings((prev) => ({ ...prev, voiceGuardian: enabled }));
          if (enabled) userStoppedManuallyRef.current = false;
          showToast({
            title: 'Wake Word',
            body: enabled ? 'Hands-free "Neha" detection ON.' : 'Wake word turned OFF.',
          });
          return undefined;
        }
        case 'toggle_mute': {
          const muted = Boolean(action.muted);
          setVoiceSettings((prev) => ({ ...prev, autoSpeak: !muted }));
          if (muted && 'speechSynthesis' in window) window.speechSynthesis.cancel();
          return undefined;
        }
        case 'set_speech_rate': {
          if (typeof action.rate === 'number') {
            const clamped = Math.max(0.8, Math.min(1.25, action.rate));
            setVoiceSettings((prev) => ({ ...prev, speechRate: clamped }));
          }
          return undefined;
        }
        case 'clear_transcript': {
          setMessages([]);
          return undefined;
        }
        case 'open_camera': {
          setCameraFacing(action.facing === 'user' ? 'user' : 'environment');
          setCameraOpen(true);
          return undefined;
        }
        case 'take_screenshot': {
          void takeScreenshot();
          return undefined;
        }
        case 'flashlight': {
          void toggleFlashlight(Boolean(action.enabled));
          return undefined;
        }
        case 'show_intruder_photos': {
          setSettingsTab('guard');
          setScreen('settings');
          return undefined;
        }
        case 'save_memory': {
          const text = (action.text || '').trim().slice(0, 240);
          if (text) {
            const lower = text.toLowerCase();
            setMemories((prev) => {
              const filtered = prev.filter((m) => m.text.toLowerCase() !== lower);
              return [
                { id: makeId('mem'), text, createdAt: new Date().toLocaleDateString() },
                ...filtered,
              ].slice(0, 250);
            });
            showToast({ title: 'Memory saved', body: text });
          }
          return undefined;
        }
        case 'forget_memory': {
          if (action.clearAll) {
            setMemories([]);
            showToast({ title: 'Memory cleared', body: 'All long-term memories removed.' });
            return undefined;
          }
          const query = (action.query || action.text || '').trim();
          if (query) {
            const matchedIds = findMatchingMemoryIds(memoriesRef.current, query);
            if (matchedIds.length > 0) {
              const drop = new Set(matchedIds);
              setMemories((prev) => prev.filter((m) => !drop.has(m.id)));
              showToast({
                title: 'Memory forgotten',
                body: `Removed ${matchedIds.length} matching ${matchedIds.length === 1 ? 'memory' : 'memories'}.`,
              });
            } else {
              showToast({ title: 'Memory check', body: `No saved memory matched "${query}".` });
            }
          }
          return undefined;
        }
        case 'launch_app': {
          const name = (action.name || action.label || '').trim();
          if (name && isNativeAndroid()) {
            const ok = launchNativeApp(name);
            if (!ok) {
              showToast({
                title: 'App not found',
                body: `Could not find "${name}" installed on this phone.`,
              });
            }
          } else if (name) {
            showToast({
              title: 'Android APK required',
              body: `Launching "${name}" directly requires the installed NEHA Android APK.`,
            });
          }
          return undefined;
        }
        case 'install_app':
        case 'update_app': {
          const name = (action.name || action.label || '').trim();
          const mode = action.type === 'update_app' ? 'update' : 'install';
          if (!name) return undefined;
          const storeUrl = `https://play.google.com/store/search?q=${encodeURIComponent(name)}&c=apps`;
          if (isNativeAndroid()) {
            const ok = openPlayStoreApp(name, mode);
            if (!ok) {
              return { label: `Play Store: ${name}`, url: storeUrl, kind: 'web' };
            }
            return undefined;
          }
          return { label: `${mode === 'update' ? 'Update' : 'Install'} ${name}`, url: storeUrl, kind: 'web' };
        }
        case 'uninstall_app': {
          const name = (action.name || action.label || '').trim();
          if (!name) return undefined;
          if (isNativeAndroid()) {
            const ok = uninstallNativeApp(name);
            if (!ok) {
              showToast({
                title: 'App not found',
                body: `Could not find "${name}" installed to uninstall.`,
              });
            }
          } else {
            showToast({
              title: 'Android APK required',
              body: `Uninstalling "${name}" works inside the installed NEHA Android APK.`,
            });
          }
          return undefined;
        }
        case 'gesture_action': {
          if (!isNativeAndroid()) {
            showToast({
              title: 'Android APK required',
              body: 'Screen gestures require the installed NEHA Android APK with Accessibility enabled.',
            });
            return undefined;
          }
          if (!isNativeAccessibilityEnabled()) {
            showToast({
              title: 'Enable Accessibility',
              body: 'Turn on NEHA Accessibility Service to let me tap, swipe, or scroll apps.',
            });
            openNativeAccessibilitySettings();
            return undefined;
          }
          const g = action.gesture || 'swipe_up';
          const ok = performNativeGesture(
            g,
            typeof action.x === 'number' ? action.x : 0.5,
            typeof action.y === 'number' ? action.y : 0.5,
            action.text || ''
          );
          if (!ok) {
            showToast({
              title: 'Action unavailable',
              body: action.text
                ? `Could not find "${action.text}" on screen right now.`
                : 'Gesture could not be performed.',
            });
          }
          return undefined;
        }
        case 'call_link': {
          const digits = sanitizePhoneDigits(action.phone || '');
          const safeUrl = sanitizeActionUrl(`tel:${digits}`);
          if (safeUrl) {
            const link: ActionLink = {
              label: action.label || `Call ${digits}`,
              url: safeUrl,
              kind: 'tel',
            };
            showToast({
              title: 'Dialer ready',
              body: `Tap to call ${digits}`,
              linkUrl: safeUrl,
              linkLabel: link.label,
            });
            return link;
          }
          return undefined;
        }
        case 'whatsapp_link': {
          const digits = (action.phone || '').replace(/[^0-9]/g, '');
          const waRaw = action.text
            ? `https://wa.me/${digits}?text=${encodeURIComponent(action.text)}`
            : `https://wa.me/${digits}`;
          const safeUrl = sanitizeActionUrl(waRaw);
          if (safeUrl) {
            const link: ActionLink = {
              label: action.label || 'Open WhatsApp Chat',
              url: safeUrl,
              kind: 'whatsapp',
            };
            showToast({
              title: 'WhatsApp ready',
              body: 'Tap to open chat safely.',
              linkUrl: safeUrl,
              linkLabel: link.label,
            });
            return link;
          }
          return undefined;
        }
        case 'open_url': {
          const safeUrl = action.url ? sanitizeActionUrl(action.url) : null;
          if (safeUrl) {
            const link: ActionLink = {
              label: action.label || 'Open link',
              url: safeUrl,
              kind: safeUrl.startsWith('tel:') ? 'tel' : 'web',
            };
            showToast({
              title: 'Ready to open',
              body: `Tap to launch ${action.label || safeUrl}`,
              linkUrl: safeUrl,
              linkLabel: link.label,
            });
            return link;
          }
          return undefined;
        }
        case 'open_media_studio': {
          setMediaSection(action.section || 'image_gen');
          setScreen('media_studio');
          return undefined;
        }
        case 'open_settings': {
          const validTabs: SettingsTab[] = [
            'general',
            'local_llms',
            'chat',
            'topic_explain',
            'offline',
            'voice',
            'media',
            'avatar',
            'guard',
            'alarms',
            'device',
            'studio',
            'memory',
            'profile',
            'android',
          ];
          if (action.tab && validTabs.includes(action.tab)) {
            setSettingsTab(action.tab);
            setScreen('settings');
          }
          return undefined;
        }
        case 'device_report':
        default:
          return undefined;
      }
    },
    [showToast, takeScreenshot, toggleFlashlight]
  );

  const handleAction = useCallback(
    (action: NehaAction, skipPermission = false): ActionLink | undefined => {
      if (!skipPermission) {
        let prompt: { title: string; body: string } | null = null;
        if (action.type === 'uninstall_app') {
          const target = (action.name || action.label || 'this app').trim();
          prompt = {
            title: 'Permission required: Uninstall app',
            body: `Allow NEHA to open Android's uninstall confirmation for "${target}"?`,
          };
        } else if (action.type === 'install_app') {
          const target = (action.name || action.label || 'this app').trim();
          prompt = {
            title: 'Permission required: Install app',
            body: `Allow NEHA to open Google Play Store to install "${target}"?`,
          };
        } else if (action.type === 'update_app') {
          const target = (action.name || action.label || 'this app').trim();
          prompt = {
            title: 'Permission required: Update app',
            body: `Allow NEHA to open Google Play Store to update "${target}"?`,
          };
        } else if (action.type === 'gesture_action') {
          const detail = action.text ? `tap "${action.text}"` : (action.gesture || 'gesture').replace('_', ' ');
          prompt = {
            title: 'Permission required: Screen action',
            body: `Allow NEHA to perform "${detail}" using Accessibility Service?`,
          };
        } else if (action.type === 'forget_memory' && action.clearAll) {
          prompt = {
            title: 'Permission required: Clear all memories',
            body: 'Allow NEHA to erase everything stored in long-term memory?',
          };
        } else if (action.type === 'call_link') {
          prompt = {
            title: 'Permission required: Prepare call',
            body: `Allow NEHA to prepare a phone call link for ${action.phone || 'this number'}?`,
          };
        } else if (action.type === 'whatsapp_link') {
          prompt = {
            title: 'Permission required: Open WhatsApp link',
            body: `Allow NEHA to prepare a WhatsApp chat link${action.phone ? ` for ${action.phone}` : ''}?`,
          };
        }
        if (prompt) {
          setPendingPermission({ title: prompt.title, body: prompt.body, action });
          return undefined;
        }
      }
      return executeAction(action);
    },
    [executeAction]
  );

  // Forward ref to allow TTS onend -> restart listening without circular deps
  const startListeningRef = useRef<() => void>(() => {});
  const ttsCooldownUntilRef = useRef<number>(0);

  const fetchTtsClip = useCallback(
    async (
      text: string,
      language: string,
      tone: NehaTone
    ): Promise<{ audioBase64: string; mimeType: string } | null> => {
      if (!navigator.onLine || !text.trim()) return null;
      if (Date.now() < ttsCooldownUntilRef.current) return null;

      if (isNativeAndroid()) {
        const nativeTts = await callNativeTts({
          text: text.slice(0, 1500),
          language,
          tone,
        });
        if (nativeTts.quotaExceeded) {
          ttsCooldownUntilRef.current = Date.now() + 60 * 1000;
          return null;
        }
        if (nativeTts.ok && nativeTts.audioBase64) {
          ttsCooldownUntilRef.current = 0;
          return {
            audioBase64: nativeTts.audioBase64,
            mimeType: nativeTts.mimeType || 'audio/wav',
          };
        }
        return null;
      }

      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 12000);
      try {
        const ttsRes = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            text: text.slice(0, 1500),
            language,
            tone,
          }),
        });
        if (ttsRes.status === 429) {
          const data = (await ttsRes.json().catch(() => ({}))) as { retryAfterMs?: number };
          const waitMs =
            typeof data.retryAfterMs === 'number' && data.retryAfterMs > 0
              ? Math.min(data.retryAfterMs, 60 * 1000)
              : 60 * 1000;
          ttsCooldownUntilRef.current = Date.now() + waitMs;
          return null;
        }
        if (!ttsRes.ok) return null;
        const payload = (await ttsRes.json()) as { audioBase64?: string; mimeType?: string };
        if (!payload.audioBase64) return null;
        ttsCooldownUntilRef.current = 0;
        return {
          audioBase64: payload.audioBase64,
          mimeType: payload.mimeType || 'audio/wav',
        };
      } catch {
        return null;
      } finally {
        window.clearTimeout(timer);
      }
    },
    []
  );

  const speakResponse = useCallback(
    async (
      rawText: string,
      explicitTone?: NehaTone | null,
      userPrompt?: string,
      options?: {
        onReadyToReveal?: () => void;
        prefetchedFirstChunk?: {
          text: string;
          promise: Promise<{ audioBase64: string; mimeType: string } | null>;
        };
      }
    ) => {
      const cleaned = cleanTextForSpeech(rawText);
      const shouldSpeak = voiceSettingsRef.current.autoSpeak && cleaned.length > 0;
      const myToken = sessionTokenRef.current;

      let revealed = false;
      const revealOnce = () => {
        if (revealed) return;
        revealed = true;
        options?.onReadyToReveal?.();
      };

      const finishCycle = () => {
        revealOnce();
        isBusyProcessingRef.current = false;
        if (
          isActiveRef.current &&
          (voiceSettingsRef.current.continuousMode || voiceSettingsRef.current.voiceGuardian) &&
          (getSpeechRecognitionCtor() || canUseMediaRecorder())
        ) {
          setOrbState('listening');
          setStatusText('Listening… Speak now!');
          restartTimerRef.current = window.setTimeout(() => {
            if (isActiveRef.current && !isBusyProcessingRef.current) {
              startListeningRef.current();
            }
          }, 260);
        } else {
          setOrbState('idle');
          setStatusText('Ready');
          if (!voiceSettingsRef.current.continuousMode && !voiceSettingsRef.current.voiceGuardian) {
            setIsActive(false);
            stopMicMeter();
          }
        }
      };

      if (!shouldSpeak) {
        finishCycle();
        return;
      }

      const detectedLang = detectTextLanguage(cleaned, voiceSettingsRef.current.language);
      const tone: NehaTone = explicitTone || detectEmotionTone(cleaned, userPrompt);
      const markSpeakingNow = () => {
        if (myToken !== sessionTokenRef.current) return;
        revealOnce();
        setOrbState('speaking');
        setStatusText('Speaking…');
      };

      // Keep UI in "Thinking…" until the very first audio frame actually starts playing
      // so text and voice appear together instead of text sitting silently for seconds.
      if (!options?.onReadyToReveal) {
        setOrbState('speaking');
        setStatusText('Speaking…');
      }

      // 1. Primary (online & not in quota cooldown): real Gemini 3.8 Kore female voice modulated by emotion tone
      if (navigator.onLine && Date.now() >= ttsCooldownUntilRef.current) {
        try {
          const chunks =
            options?.prefetchedFirstChunk &&
            cleaned.startsWith(options.prefetchedFirstChunk.text) &&
            cleaned.length > 700
              ? [
                  options.prefetchedFirstChunk.text,
                  ...splitTextForFastTts(cleaned.slice(options.prefetchedFirstChunk.text.length).trim()),
                ]
              : splitTextForFastTts(cleaned);

          // Prefetch ALL chunks concurrently right away so there is zero pause between chunks
          const clipPromises = chunks.map((chunkText, idx) =>
            idx === 0 &&
            options?.prefetchedFirstChunk &&
            cleaned.startsWith(options.prefetchedFirstChunk.text) &&
            cleaned.length > 700
              ? options.prefetchedFirstChunk.promise
              : fetchTtsClip(chunkText, detectedLang, tone).catch(() => null)
          );

          const firstClip = await clipPromises[0];
          if (myToken !== sessionTokenRef.current) {
            revealOnce();
            return;
          }

          const speakRemainderFallback = async (textPart: string) => {
            if (!textPart.trim() || myToken !== sessionTokenRef.current) return;
            const tunedPart = getToneFallbackPitchRate(
              tone,
              voiceSettingsRef.current.speechRate,
              voiceSettingsRef.current.speechPitch
            );
            if (isNativeAndroid()) {
              await speakNativeTts(textPart, detectedLang, tunedPart.rate, tunedPart.pitch);
              return;
            }
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
              await new Promise<void>((resolve) => {
                const u = new SpeechSynthesisUtterance(textPart);
                const v = pickPreferredFemaleVoice(
                  voicesRef.current,
                  voiceSettingsRef.current.voiceURI,
                  detectedLang
                );
                if (v) u.voice = v;
                u.lang = detectedLang;
                u.rate = tunedPart.rate;
                u.pitch = tunedPart.pitch;
                u.onend = () => resolve();
                u.onerror = () => resolve();
                window.speechSynthesis.speak(u);
              });
            }
          };

          if (firstClip?.audioBase64) {
            const playClip = async (clip: { audioBase64: string; mimeType: string }, isFirst: boolean) => {
              const playbackSpeed = Math.max(0.8, Math.min(1.25, voiceSettingsRef.current.speechRate));
              if (isNativeAndroid()) {
                return await playNativeAudio(
                  clip.audioBase64,
                  clip.mimeType || 'audio/wav',
                  playbackSpeed,
                  isFirst ? markSpeakingNow : undefined
                );
              }

              if (activeAudioRef.current) {
                try {
                  activeAudioRef.current.pause();
                } catch {
                  // ignore
                }
              }
              const audio = new Audio(
                `data:${clip.mimeType || 'audio/wav'};base64,${clip.audioBase64}`
              );
              audio.preload = 'auto';
              audio.playbackRate = playbackSpeed;
              activeAudioRef.current = audio;

              const ok = await new Promise<boolean>((resolve) => {
                let settled = false;
                const done = (val: boolean) => {
                  if (settled) return;
                  settled = true;
                  resolve(val);
                };
                if (isFirst) {
                  audio.onplaying = () => markSpeakingNow();
                }
                audio.onended = () => done(true);
                audio.onerror = () => done(false);
                audio
                  .play()
                  .then(() => {
                    if (isFirst) markSpeakingNow();
                  })
                  .catch(() => done(false));
              });

              if (activeAudioRef.current === audio) {
                activeAudioRef.current = null;
              }
              return ok;
            };

            const firstPlayed = await playClip(firstClip, true);
            if (myToken !== sessionTokenRef.current) {
              revealOnce();
              return;
            }
            if (firstPlayed) {
              for (let i = 1; i < clipPromises.length; i++) {
                if (myToken !== sessionTokenRef.current) return;
                const nextClip = await clipPromises[i];
                if (myToken !== sessionTokenRef.current) return;
                if (nextClip?.audioBase64) {
                  const ok = await playClip(nextClip, false);
                  if (!ok) await speakRemainderFallback(chunks[i]);
                } else {
                  await speakRemainderFallback(chunks[i]);
                }
              }
              if (myToken !== sessionTokenRef.current) return;
              finishCycle();
              return;
            }
          }
        } catch {
          // Gracefully fall back to native Android TTS or language-matched browser female TTS
        }
      }

      if (myToken !== sessionTokenRef.current) {
        revealOnce();
        return;
      }

      const tuned = getToneFallbackPitchRate(
        tone,
        voiceSettingsRef.current.speechRate,
        voiceSettingsRef.current.speechPitch
      );

      // 2a. Native Android APK fallback: real Android TextToSpeech (works reliably online & offline)
      if (isNativeAndroid()) {
        await speakNativeTts(cleaned, detectedLang, tuned.rate, tuned.pitch, markSpeakingNow);
        if (myToken !== sessionTokenRef.current) {
          revealOnce();
          return;
        }
        finishCycle();
        return;
      }

      // 2b. Browser fallback: SpeechSynthesis matched to exact detected language with keep-alive heartbeat
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        finishCycle();
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(cleaned);
        const voice = pickPreferredFemaleVoice(
          voicesRef.current,
          voiceSettingsRef.current.voiceURI,
          detectedLang
        );
        if (voice) utt.voice = voice;
        utt.lang = detectedLang;
        utt.rate = tuned.rate;
        utt.pitch = tuned.pitch;

        let heartbeat: number | null = null;
        const stopHeartbeat = () => {
          if (heartbeat !== null) {
            window.clearInterval(heartbeat);
            heartbeat = null;
          }
        };

        utt.onstart = () => {
          markSpeakingNow();
          // Prevent Chromium/Android WebView from auto-pausing long utterances after ~14s
          heartbeat = window.setInterval(() => {
            try {
              if (window.speechSynthesis.speaking && window.speechSynthesis.paused) {
                window.speechSynthesis.resume();
              }
            } catch {
              stopHeartbeat();
            }
          }, 3500);
        };
        utt.onend = () => {
          stopHeartbeat();
          finishCycle();
        };
        utt.onerror = () => {
          stopHeartbeat();
          finishCycle();
        };

        window.speechSynthesis.speak(utt);
      } catch {
        finishCycle();
      }
    },
    [fetchTtsClip, stopMicMeter]
  );

  const sendToNeha = useCallback(
    async (
      promptText: string,
      attachment?: FileAttachmentPayload,
      inlineTask?: InlineChatMediaTask
    ) => {
      const cleanedPrompt = promptText.trim();
      if (!cleanedPrompt) return;

      // Pause recognition while NEHA thinks & speaks so she doesn't hear herself
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }

      isBusyProcessingRef.current = true;
      setInterimTranscript('');
      setOrbState('thinking');
      setStatusText('Thinking…');

      const health = await readDeviceHealth();

      // Auto-learn personal facts into long-term memory (works both online & offline)
      if (!attachment) {
        const autoFact = autoExtractMemoryFromMessage(cleanedPrompt);
        if (autoFact) {
          const lowerFact = autoFact.toLowerCase();
          setMemories((prev) => {
            if (prev.some((m) => m.text.toLowerCase() === lowerFact)) return prev;
            return [
              { id: makeId('mem'), text: autoFact, createdAt: new Date().toLocaleDateString() },
              ...prev,
            ].slice(0, 250);
          });
        }
      }

      // Fast-path instant local execution for direct spoken/typed commands (no attachment or explicit creative tool)
      if (!attachment && !inlineTask) {
        const localHit = matchLocalCommand(cleanedPrompt, {
          health,
          memories: memoriesRef.current,
          voiceSettings: voiceSettingsRef.current,
          touchGuardActive: touchGuardActiveRef.current,
          weather: weatherRef.current,
          isNative: isNativeAndroid(),
        });

        if (localHit) {
          if (localHit.action.type === 'clear_transcript') {
            handleAction(localHit.action);
            appendMessage({ role: 'assistant', text: localHit.replyText });
            void speakResponse(localHit.replyText, null, cleanedPrompt);
            return;
          }

          const currentSpeaker = matchedSpeakerRef.current || undefined;
          matchedSpeakerRef.current = '';
          appendMessage({ role: 'user', text: cleanedPrompt, speakerName: currentSpeaker });
          const requiresApproval =
            localHit.action.type === 'uninstall_app' ||
            localHit.action.type === 'install_app' ||
            localHit.action.type === 'update_app' ||
            localHit.action.type === 'gesture_action' ||
            localHit.action.type === 'call_link' ||
            localHit.action.type === 'whatsapp_link' ||
            (localHit.action.type === 'forget_memory' && Boolean(localHit.action.clearAll));
          const derivedLink = handleAction(localHit.action) || (requiresApproval ? undefined : localHit.actionLink);
          appendMessage({
            role: 'assistant',
            text: localHit.replyText,
            actionLink: derivedLink,
          });
          void speakResponse(localHit.replyText, null, cleanedPrompt);
          return;
        }
      }

      const verifiedSpeakerName = matchedSpeakerRef.current || undefined;
      matchedSpeakerRef.current = '';

      // Inline Prompt Write / Image Gen / Video Gen / Image Edit / Video Edit right inside Main Interface Chat
      const mediaTask = detectInlineChatMediaIntent(cleanedPrompt, attachment, inlineTask);
      if (mediaTask) {
        appendMessage({
          role: 'user',
          text: cleanedPrompt,
          attachmentName: attachment?.name,
          speakerName: verifiedSpeakerName,
        });
        const label =
          mediaTask === 'prompt_write'
            ? 'Writing detailed prompt…'
            : mediaTask === 'image_gen'
            ? 'Creating image…'
            : mediaTask === 'video_gen'
            ? 'Creating video clip & storyboard…'
            : mediaTask === 'image_edit'
            ? 'Editing your photo…'
            : 'Preparing Video Editor…';
        setStatusText(label);
        const placeholderId = appendMessage({
          role: 'assistant',
          text: label,
          streaming: true,
        });
        try {
          const result = await runInlineChatMediaTask({
            task: mediaTask,
            prompt: cleanedPrompt,
            attachment,
            language: voiceSettingsRef.current.language,
          });
          setMessages((prev) =>
            prev.map((m) =>
              m.id === placeholderId
                ? {
                    ...m,
                    text: result.replyText,
                    mediaPreview: result.mediaPreview,
                    streaming: false,
                  }
                : m
            )
          );
          if (mediaTask === 'video_edit') {
            setMediaSection('video_edit');
          }
          const spokenSummary =
            result.replyText.length > 220
              ? result.replyText.slice(0, 220).split('\n')[0]
              : result.replyText;
          void speakResponse(spokenSummary, result.tone || 'normal', cleanedPrompt);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Media action failed.';
          logIssue({ severity: 'error', source: 'Inline Media', message: msg });
          setMessages((prev) =>
            prev.map((m) =>
              m.id === placeholderId ? { ...m, text: `Sorry, I couldn't complete that: ${msg}`, streaming: false } : m
            )
          );
          setOrbState('idle');
          setStatusText('Ready');
          isBusyProcessingRef.current = false;
        }
        return;
      }

      // Seamless Offline Brain when device has no internet connection or Offline Mode is selected
      if (!navigator.onLine || aiMode === 'offline') {
        appendMessage({
          role: 'user',
          text: cleanedPrompt,
          attachmentName: attachment?.name,
          speakerName: verifiedSpeakerName,
        });
        if (attachment) {
          const msg =
            'I am currently offline, so I cannot analyze uploaded images, videos, audio, or PDFs right now. Please try again when internet is back!';
          appendMessage({ role: 'assistant', text: msg });
          void speakResponse(msg, 'normal', cleanedPrompt);
          return;
        }
        const offlineReply = runSpecializedOfflineTask(cleanedPrompt, offlineModelId, {
          profile: profileRef.current,
          memories: memoriesRef.current,
          health,
          weather: weatherRef.current,
          isNative: isNativeAndroid(),
          online: false,
        });
        appendMessage({ role: 'assistant', text: offlineReply.replyText });
        void speakResponse(offlineReply.replyText, offlineReply.tone, cleanedPrompt);
        return;
      }

      // Build clean conversation history BEFORE appending the new user turn (prevents duplicate prompts)
      const historyPayload = messagesRef.current
        .filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.streaming)
        .slice(-14)
        .map((m) => ({
          role: m.role as 'user' | 'assistant',
          text: m.text.replace(/\[\[NEHA_ACTION:[\s\S]*?\]\]/g, '').trim(),
        }))
        .filter((m) => m.text.length > 0);

      appendMessage({
        role: 'user',
        text: cleanedPrompt,
        attachmentName: attachment?.name,
        speakerName: verifiedSpeakerName,
      });

      const assistantId = appendMessage({
        role: 'assistant',
        text: '',
        streaming: true,
      });

      const now = new Date();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const chatPayload = {
        message: cleanedPrompt,
        speakerName: verifiedSpeakerName,
        history: historyPayload,
        profile: profileRef.current
          ? {
              name: profileRef.current.name,
              gender: profileRef.current.gender,
              caste: profileRef.current.caste,
              age: profileRef.current.age,
            }
          : undefined,
        memories: memoriesRef.current.map((m) => ({ text: m.text })),
        language: voiceSettingsRef.current.language,
        deviceContext: {
          weekday: now.toLocaleDateString('en-US', { weekday: 'long' }),
          localDate: now.toLocaleDateString('en-US', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          }),
          localTime: now.toLocaleTimeString('en-US'),
          batteryLevel: health.batteryLevel,
          charging: health.charging,
          online: health.online,
          memoryGb: health.memoryGb,
          storageInfo: health.storageInfo,
          screen: health.screen,
          timezone: health.timezone,
          weather: weatherRef.current
            ? `${weatherRef.current.city}: ${weatherRef.current.temperatureC}°C, ${weatherRef.current.condition}, feels like ${weatherRef.current.feelsLikeC}°C, humidity ${weatherRef.current.humidity}%, wind ${weatherRef.current.windKmh} km/h, high ${weatherRef.current.tempMaxC}°C / low ${weatherRef.current.tempMinC}°C`
            : undefined,
        },
        attachment: attachment
          ? {
              name: attachment.name,
              mimeType: attachment.mimeType,
              base64Data: attachment.base64Data,
              textContent: attachment.textContent,
            }
          : undefined,
      };

      const syncSpeak = voiceSettingsRef.current.autoSpeak;
      let prefetchedFirstChunk:
        | {
            text: string;
            promise: Promise<{ audioBase64: string; mimeType: string } | null>;
          }
        | undefined;

      try {
        let accumulated = '';
        if (isNativeAndroid()) {
          const nativeRes = await callNativeChat(chatPayload);
          if (!nativeRes.ok || !nativeRes.fullText) {
            throw new Error(
              nativeRes.error || 'Please add your Gemini API key in Settings > Gemini AI.'
            );
          }
          accumulated = nativeRes.fullText;
        } else {
          const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify(chatPayload),
          });

          if (!response.ok) {
            let errMsg = 'Could not reach NEHA right now.';
            try {
              const errJson = (await response.json()) as { error?: string };
              if (errJson.error) errMsg = errJson.error;
            } catch {
              // keep default
            }
            throw new Error(errMsg);
          }

          const reader = response.body?.getReader();
          if (!reader) throw new Error('Streaming response unavailable.');

          const decoder = new TextDecoder();
          let buffer = '';
          let currentEvent = 'message';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';

            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (!line) continue;
              if (line.startsWith('event:')) {
                currentEvent = line.slice(6).trim();
                continue;
              }
              if (line.startsWith('data:')) {
                const payloadRaw = line.slice(5).trim();
                try {
                  const payload = JSON.parse(payloadRaw) as {
                    text?: string;
                    fullText?: string;
                    message?: string;
                  };
                  if (currentEvent === 'delta' && payload.text) {
                    accumulated += payload.text;
                    const visible = stripNehaControlTags(accumulated);
                    // Always stream text into chat immediately so replies appear instantaneously
                    setMessages((prev) =>
                      prev.map((m) =>
                        m.id === assistantId ? { ...m, text: visible, streaming: true } : m
                      )
                    );
                    if (
                      syncSpeak &&
                      !prefetchedFirstChunk &&
                      navigator.onLine &&
                      Date.now() >= ttsCooldownUntilRef.current
                    ) {
                      // Start synthesizing sentence 1 while Gemini is still streaming the rest
                      const firstSentence = extractLeadingSentence(visible);
                      if (firstSentence) {
                        const earlyLang = detectTextLanguage(
                          firstSentence,
                          voiceSettingsRef.current.language
                        );
                        const earlyTone = detectEmotionTone(firstSentence, cleanedPrompt);
                        prefetchedFirstChunk = {
                          text: firstSentence,
                          promise: fetchTtsClip(firstSentence, earlyLang, earlyTone).catch(
                            () => null
                          ),
                        };
                      }
                    }
                  } else if (currentEvent === 'done' && payload.fullText) {
                    accumulated = payload.fullText;
                  } else if (currentEvent === 'error') {
                    throw new Error(payload.message || 'NEHA encountered a Gemini error.');
                  }
                } catch (parseErr) {
                  if (currentEvent === 'error' && parseErr instanceof Error) {
                    throw parseErr;
                  }
                }
              }
            }
          }
        }

        const { cleanText, actions, tone } = extractNehaActions(accumulated);
        let inlineLink: ActionLink | undefined;
        for (const act of actions) {
          const produced = handleAction(act);
          if (produced) inlineLink = produced;
        }

        // Reveal final text immediately, then speak concurrently with zero hidden gap
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, text: cleanText, streaming: false, actionLink: inlineLink }
              : m
          )
        );
        void speakResponse(cleanText, tone, cleanedPrompt, {
          prefetchedFirstChunk,
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        const message =
          err instanceof Error ? err.message : 'Network error while reaching Gemini.';
        const isNetworkError =
          !navigator.onLine || /network|fetch|offline|unreachable|timeout/i.test(message);

        if (isNetworkError && !attachment) {
          const offlineReply = runSpecializedOfflineTask(cleanedPrompt, offlineModelId, {
            profile: profileRef.current,
            memories: memoriesRef.current,
            health,
            weather: weatherRef.current,
            isNative: isNativeAndroid(),
            online: false,
          });
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, role: 'assistant', text: offlineReply.replyText, streaming: false }
                : m
            )
          );
          void speakResponse(offlineReply.replyText, offlineReply.tone, cleanedPrompt);
          return;
        }

        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, role: 'system', text: message, streaming: false }
              : m
          )
        );
        isBusyProcessingRef.current = false;
        setOrbState('idle');
        setStatusText('Error');
        if (isActiveRef.current) {
          setIsActive(false);
          stopMicMeter();
        }
      } finally {
        abortControllerRef.current = null;
      }
    },
    [aiMode, appendMessage, fetchTtsClip, handleAction, offlineModelId, speakResponse, stopMicMeter]
  );

  const startSpeechRecognitionFallback = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setIsActive(false);
      setOrbState('idle');
      setStatusText('Speech unavailable');
      appendMessage({
        role: 'system',
        text: 'Speech recognition is not supported by this browser. You can type a message below to talk with NEHA.',
      });
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onerror = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }

    const token = sessionTokenRef.current;
    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = resolveRecognitionLang(voiceSettingsRef.current.language);

    let finalUtterance = '';
    let lastInterim = '';

    rec.onresult = (event) => {
      if (token !== sessionTokenRef.current) return;
      // Rebuild from index 0 so Android WebView/Chrome never duplicates overlapping phrases
      let builtFinal = '';
      let interim = '';
      for (let i = 0; i < event.results.length; i++) {
        const resItem = event.results[i];
        const chunk = resItem?.[0]?.transcript || '';
        if (resItem?.isFinal) {
          builtFinal += `${chunk} `;
        } else {
          interim += `${chunk} `;
        }
      }
      finalUtterance = builtFinal.trim();
      lastInterim = interim.trim();
      setInterimTranscript(lastInterim || finalUtterance);
    };

    rec.onerror = (event) => {
      if (token !== sessionTokenRef.current) return;
      if (event.error === 'aborted') return;

      if (
        (event.error === 'service-not-allowed' ||
          event.error === 'network' ||
          event.error === 'language-not-supported') &&
        navigator.onLine &&
        canUseMediaRecorder() &&
        !sttFallbackTriedRef.current
      ) {
        sttFallbackTriedRef.current = true;
        preferFallbackSttRef.current = true;
        try {
          rec.onend = null;
          rec.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
        startListeningRef.current();
        return;
      }

      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        const inIframe = (() => {
          try {
            return window.self !== window.top;
          } catch {
            return true;
          }
        })();

        const reportDiagnostic = (permState: string) => {
          if (inIframe) {
            appendMessage({
              role: 'assistant',
              text: 'Voice microphone is blocked inside this embedded preview frame. Tap below to open NEHA AI directly in Chrome for hands-free voice, or keep chatting by typing here!',
              actionLink: {
                label: 'Open NEHA AI in Chrome',
                url: window.location.href,
                kind: 'web',
              },
            });
          } else if (permState === 'granted') {
            appendMessage({
              role: 'system',
              text: 'Microphone is allowed, but browser speech recognition could not start (another app or tab may be holding the mic). Close other mic apps and tap START again, or type below.',
            });
          } else {
            appendMessage({
              role: 'system',
              text: 'Microphone permission was denied. Tap the site-settings/lock icon in your browser bar, set Microphone to Allow, reload, and press START.',
            });
          }
        };

        if (navigator.permissions?.query) {
          navigator.permissions
            .query({ name: 'microphone' as PermissionName })
            .then((res) => reportDiagnostic(res.state))
            .catch(() => reportDiagnostic('unknown'));
        } else {
          reportDiagnostic('unknown');
        }
        stopAll();
        return;
      }

      if (event.error === 'audio-capture') {
        appendMessage({
          role: 'system',
          text: 'No microphone audio could be captured. Check that your microphone is connected and not used by another app.',
        });
        stopAll();
        return;
      }

      if (event.error === 'network') {
        appendMessage({
          role: 'system',
          text: 'Speech recognition needs an active internet connection. Please check your connection or type a message below.',
        });
        stopAll();
        return;
      }

      if (event.error === 'no-speech' && isActiveRef.current && !isBusyProcessingRef.current) {
        setStatusText('Listening… Speak now!');
      }
    };

    rec.onend = () => {
      if (token !== sessionTokenRef.current) return;
      recognitionRef.current = null;
      // Use lastInterim if Android WebView ended before marking isFinal=true
      const spoken = (finalUtterance || lastInterim).trim();
      const samples = voiceSamplesRef.current;
      voiceSamplesRef.current = [];

      if (spoken && isActiveRef.current) {
        const enabledProfiles = authorizedVoicesRef.current.filter((p) => p.enabled);
        if (ownerVoiceOnlyRef.current && enabledProfiles.length > 0) {
          const match = verifyUtteranceSamples(samples, authorizedVoicesRef.current, voicePolicyRef.current);
          if (match.status !== 'authorized' || !match.matchedProfile) {
            matchedSpeakerRef.current = '';
            setInterimTranscript('');
            setStatusText('Ignored unknown voice');
            logIssue({
              severity: 'info',
              source: 'Voice ID',
              message: match.reason,
            });
            restartTimerRef.current = window.setTimeout(() => {
              if (token === sessionTokenRef.current && isActiveRef.current && !isBusyProcessingRef.current) {
                startListeningRef.current();
              }
            }, 350);
            return;
          }
          const matchedId = match.matchedProfile.id;
          matchedSpeakerRef.current = match.matchedProfile.name;
          setAuthorizedVoices((prev) =>
            prev.map((p) =>
              p.id === matchedId ? { ...p, lastMatchedAt: new Date().toLocaleTimeString() } : p
            )
          );
        }

        if (voiceSettingsRef.current.voiceGuardian && !wakeActiveRef.current) {
          const lower = spoken.toLowerCase();
          const hasWake =
            lower.includes('neha') ||
            lower.includes('hey neha') ||
            lower.includes('hi neha') ||
            lower.includes('hello neha') ||
            spoken.includes('नेहा') ||
            spoken.includes('নেহা');

          if (!hasWake) {
            setInterimTranscript('');
            setStatusText('Waiting for "Neha"…');
            restartTimerRef.current = window.setTimeout(() => {
              if (token === sessionTokenRef.current && isActiveRef.current && !isBusyProcessingRef.current) {
                startListeningRef.current();
              }
            }, 300);
            return;
          }
          wakeActiveRef.current = true;
        }

        void sendToNeha(spoken);
        return;
      }

      if (isActiveRef.current && !isBusyProcessingRef.current) {
        restartTimerRef.current = window.setTimeout(() => {
          if (token === sessionTokenRef.current && isActiveRef.current && !isBusyProcessingRef.current) {
            startListeningRef.current();
          }
        }, 420);
      }
    };

    recognitionRef.current = rec;
    setOrbState('listening');
    setStatusText(
      voiceSettingsRef.current.voiceGuardian && !wakeActiveRef.current
        ? 'Say "Neha" to wake…'
        : 'Listening… Speak now!'
    );

    try {
      rec.start();
    } catch {
      appendMessage({
        role: 'system',
        text: 'Could not start speech recognition. Please try pressing START again.',
      });
      stopAll();
    }
  }, [appendMessage, sendToNeha, stopAll]);

  const startListening = useCallback(() => {
    stopRecorderOnly();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onerror = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }

    // Prefer real-time SpeechRecognition when available so spoken words stream LIVE in chat with 0ms upload lag.
    // Automatically fall back to MediaRecorder + Gemini multimodal transcription when SpeechRecognition is unavailable or blocked.
    const hasLiveSpeechRec = Boolean(getSpeechRecognitionCtor());
    if (hasLiveSpeechRec && !preferFallbackSttRef.current) {
      startSpeechRecognitionFallback();
      return;
    }

    const shouldTryRecorder = navigator.onLine && canUseMediaRecorder();

    if (shouldTryRecorder) {
      const token = sessionTokenRef.current;
      const myRecId = ++recorderSeqRef.current;
      setOrbState('listening');
      setStatusText(
        voiceSettingsRef.current.voiceGuardian && !wakeActiveRef.current
          ? 'Say "Neha" to wake…'
          : 'Listening… Speak now!'
      );
      setInterimTranscript('');

      void (async () => {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          if (token !== sessionTokenRef.current || myRecId !== recorderSeqRef.current) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          recorderStreamRef.current = stream;

          const preferredMime = pickSupportedAudioMime();
          const recorder = preferredMime
            ? new MediaRecorder(stream, { mimeType: preferredMime })
            : new MediaRecorder(stream);
          recorderRef.current = recorder;

          const chunks: Blob[] = [];
          const startedAt = performance.now();
          let speechStartedAt = 0;
          let lastSpeechAt = 0;
          let noiseFloorSamples: number[] = [];
          let noiseFloor = 0.006;
          let peakRms = 0;
          let meterWorking = false;
          let stoppedCleanly = false;
          let safetyTimeoutId: number | null = null;
          const localSamples: LiveVoiceSample[] = [];

          const finishRecording = () => {
            if (stoppedCleanly) return;
            stoppedCleanly = true;
            if (safetyTimeoutId !== null) {
              window.clearTimeout(safetyTimeoutId);
              safetyTimeoutId = null;
            }
            if (recorderRafRef.current !== null) {
              window.cancelAnimationFrame(recorderRafRef.current);
              recorderRafRef.current = null;
            }
            if (recorderAudioCtxRef.current) {
              recorderAudioCtxRef.current.close().catch(() => {});
              recorderAudioCtxRef.current = null;
            }
            try {
              if (recorder.state !== 'inactive') {
                recorder.stop();
              }
            } catch {
              // ignore
            }
          };

          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) chunks.push(ev.data);
          };

          recorder.onstop = () => {
            const rawMime = recorder.mimeType || preferredMime || 'audio/webm';
            const cleanBaseMime = rawMime.split(';')[0].trim().toLowerCase() || 'audio/webm';
            const actualMime =
              cleanBaseMime === 'audio/x-m4a' || cleanBaseMime === 'audio/m4a'
                ? 'audio/mp4'
                : cleanBaseMime;

            stream.getTracks().forEach((t) => {
              try {
                t.stop();
              } catch {
                // ignore
              }
            });
            if (recorderStreamRef.current === stream) recorderStreamRef.current = null;
            if (recorderRef.current === recorder) recorderRef.current = null;
            setAudioLevel(0);

            if (token !== sessionTokenRef.current || myRecId !== recorderSeqRef.current) return;

            const blob = new Blob(chunks, { type: actualMime });
            const hadVoice = speechStartedAt > 0 || peakRms >= 0.006 || !meterWorking;
            if (!hadVoice || blob.size < 900) {
              if (isActiveRef.current && !isBusyProcessingRef.current) {
                restartTimerRef.current = window.setTimeout(() => {
                  if (token === sessionTokenRef.current && isActiveRef.current && !isBusyProcessingRef.current) {
                    startListeningRef.current();
                  }
                }, 220);
              }
              return;
            }

            const enabledProfiles = authorizedVoicesRef.current.filter((p) => p.enabled);
            if (ownerVoiceOnlyRef.current && enabledProfiles.length > 0) {
              const match = verifyUtteranceSamples(localSamples, authorizedVoicesRef.current, voicePolicyRef.current);
              if (match.status !== 'authorized' || !match.matchedProfile) {
                matchedSpeakerRef.current = '';
                setInterimTranscript('');
                setStatusText('Ignored unknown voice');
                logIssue({
                  severity: 'info',
                  source: 'Voice ID',
                  message: match.reason,
                });
                restartTimerRef.current = window.setTimeout(() => {
                  if (token === sessionTokenRef.current && isActiveRef.current && !isBusyProcessingRef.current) {
                    startListeningRef.current();
                  }
                }, 320);
                return;
              }
              const matchedId = match.matchedProfile.id;
              matchedSpeakerRef.current = match.matchedProfile.name;
              setAuthorizedVoices((prev) =>
                prev.map((p) =>
                  p.id === matchedId ? { ...p, lastMatchedAt: new Date().toLocaleTimeString() } : p
                )
              );
            }

            isBusyProcessingRef.current = true;
            setOrbState('thinking');
            setStatusText('Hearing…');

            void (async () => {
              try {
                const audioBase64 = await blobToBase64(blob);
                if (token !== sessionTokenRef.current) return;

                let transcript = '';
                let apiFailed = false;
                if (isNativeAndroid()) {
                  const res = await callNativeTranscribe({
                    audioBase64,
                    mimeType: actualMime,
                    language: voiceSettingsRef.current.language,
                  });
                  if (res.ok && typeof res.transcript === 'string') {
                    transcript = res.transcript.trim();
                  } else {
                    apiFailed = true;
                  }
                } else {
                  const controller = new AbortController();
                  const timer = window.setTimeout(() => controller.abort(), 12000);
                  try {
                    const res = await fetch('/api/transcribe', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      signal: controller.signal,
                      body: JSON.stringify({
                        audioBase64,
                        mimeType: actualMime,
                        language: voiceSettingsRef.current.language,
                      }),
                    });
                    if (res.ok) {
                      const json = (await res.json()) as { transcript?: string };
                      transcript = (json.transcript || '').trim();
                    } else {
                      apiFailed = true;
                    }
                  } finally {
                    window.clearTimeout(timer);
                  }
                }

                if (token !== sessionTokenRef.current) return;

                if (apiFailed && getSpeechRecognitionCtor() && !sttFallbackTriedRef.current) {
                  // Automatically switch to browser/Android SpeechRecognition once if audio transcription endpoint failed
                  sttFallbackTriedRef.current = true;
                  preferFallbackSttRef.current = false;
                  isBusyProcessingRef.current = false;
                  startSpeechRecognitionFallback();
                  return;
                }

                if (!transcript) {
                  isBusyProcessingRef.current = false;
                  if (isActiveRef.current) {
                    setOrbState('listening');
                    setStatusText('Listening… Speak closer!');
                    restartTimerRef.current = window.setTimeout(() => {
                      if (token === sessionTokenRef.current && isActiveRef.current && !isBusyProcessingRef.current) {
                        startListeningRef.current();
                      }
                    }, 220);
                  } else {
                    setOrbState('idle');
                    setStatusText('Ready');
                  }
                  return;
                }

                if (voiceSettingsRef.current.voiceGuardian && !wakeActiveRef.current) {
                  const lower = transcript.toLowerCase();
                  const hasWake =
                    lower.includes('neha') ||
                    lower.includes('hey neha') ||
                    lower.includes('hi neha') ||
                    lower.includes('hello neha') ||
                    transcript.includes('नेहा') ||
                    transcript.includes('নেহা');
                  if (!hasWake) {
                    isBusyProcessingRef.current = false;
                    setStatusText('Waiting for "Neha"…');
                    restartTimerRef.current = window.setTimeout(() => {
                      if (token === sessionTokenRef.current && isActiveRef.current && !isBusyProcessingRef.current) {
                        startListeningRef.current();
                      }
                    }, 220);
                    return;
                  }
                  wakeActiveRef.current = true;
                }

                setInterimTranscript(transcript);
                void sendToNeha(transcript);
              } catch {
                if (token !== sessionTokenRef.current) return;
                isBusyProcessingRef.current = false;
                if (getSpeechRecognitionCtor()) {
                  preferFallbackSttRef.current = true;
                  startSpeechRecognitionFallback();
                  return;
                }
                if (isActiveRef.current) {
                  restartTimerRef.current = window.setTimeout(() => {
                    if (token === sessionTokenRef.current && isActiveRef.current && !isBusyProcessingRef.current) {
                      startListeningRef.current();
                    }
                  }, 320);
                } else {
                  setOrbState('idle');
                  setStatusText('Ready');
                }
              }
            })();
          };

          recorder.start(100);
          // Hard ceiling so a recording can never hang forever even if AudioContext is suspended
          safetyTimeoutId = window.setTimeout(finishRecording, 12000);

          // Set up Web Audio sensitive adaptive RMS silence detector + live waveform meter
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            recorderAudioCtxRef.current = ctx;
            try {
              if (ctx.state === 'suspended') {
                await Promise.race([
                  ctx.resume(),
                  new Promise<void>((resolve) => window.setTimeout(resolve, 400)),
                ]);
              }
            } catch {
              // continue with safe fallback timer below
            }

            if (ctx.state === 'running' && token === sessionTokenRef.current && myRecId === recorderSeqRef.current) {
              meterWorking = true;
              const source = ctx.createMediaStreamSource(stream);
              const analyser = ctx.createAnalyser();
              analyser.fftSize = 2048;
              source.connect(analyser);
              const timeBuf = new Float32Array(analyser.fftSize);
              const freqBuf = new Uint8Array(analyser.frequencyBinCount);

              const tick = () => {
                if (stoppedCleanly || token !== sessionTokenRef.current || myRecId !== recorderSeqRef.current) {
                  return;
                }
                const now = performance.now();
                const elapsed = now - startedAt;

                analyser.getFloatTimeDomainData(timeBuf);
                let sumSq = 0;
                for (let i = 0; i < timeBuf.length; i++) {
                  sumSq += timeBuf[i] * timeBuf[i];
                }
                const rms = Math.sqrt(sumSq / timeBuf.length);
                if (rms > peakRms) peakRms = rms;
                setAudioLevel(Math.min(1, rms * 10));

                // Learn ambient noise floor safely (capped at 0.018 so talking early never poisons it!)
                if (elapsed < 220 && rms < 0.03) {
                  noiseFloorSamples.push(rms);
                  const sorted = [...noiseFloorSamples].sort((a, b) => a - b);
                  const lowIdx = Math.floor(sorted.length * 0.3);
                  noiseFloor = Math.max(0.004, Math.min(0.018, sorted[lowIdx] || 0.006));
                }

                // Sensitive threshold works for both soft phone mics and louder desktop mics
                const startThreshold = Math.max(0.009, Math.min(0.036, noiseFloor * 1.9));
                const holdThreshold = startThreshold * 0.72;

                if (rms >= (speechStartedAt === 0 ? startThreshold : holdThreshold)) {
                  if (speechStartedAt === 0) {
                    speechStartedAt = now;
                    setStatusText('Hearing you…');
                  }
                  lastSpeechAt = now;
                  const hasEnabled = authorizedVoicesRef.current.some((p) => p.enabled);
                  if (ownerVoiceOnlyRef.current && hasEnabled) {
                    analyser.getByteFrequencyData(freqBuf);
                    const sample = extractVoiceFeatures(timeBuf, freqBuf, ctx.sampleRate);
                    if (sample) {
                      localSamples.push(sample);
                    }
                  }
                }

                if (speechStartedAt > 0 && now - lastSpeechAt >= 620) {
                  finishRecording();
                  return;
                }
                if (speechStartedAt === 0 && elapsed >= 6500) {
                  // If AudioContext unexpectedly reported total silence (0), keep recording & send once so we never miss speech
                  if (peakRms < 0.0005) {
                    meterWorking = false;
                  }
                  finishRecording();
                  return;
                }
                if (elapsed >= 12000) {
                  finishRecording();
                  return;
                }

                recorderRafRef.current = window.requestAnimationFrame(tick);
              };
              recorderRafRef.current = window.requestAnimationFrame(tick);
            } else {
              // AudioContext stayed suspended (e.g. restrictive mobile WebView): record a clean 4.2s clip and transcribe directly!
              meterWorking = false;
              if (safetyTimeoutId !== null) window.clearTimeout(safetyTimeoutId);
              safetyTimeoutId = window.setTimeout(finishRecording, 4200);
            }
          } else {
            meterWorking = false;
            if (safetyTimeoutId !== null) window.clearTimeout(safetyTimeoutId);
            safetyTimeoutId = window.setTimeout(finishRecording, 4200);
          }
        } catch (err) {
          if (token !== sessionTokenRef.current || myRecId !== recorderSeqRef.current) return;
          const errName = err instanceof Error ? err.name : '';
          if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
            if (getSpeechRecognitionCtor()) {
              preferFallbackSttRef.current = true;
              startSpeechRecognitionFallback();
              return;
            }
            const inIframe = (() => {
              try {
                return window.self !== window.top;
              } catch {
                return true;
              }
            })();
            appendMessage({
              role: inIframe ? 'assistant' : 'system',
              text: inIframe
                ? 'Microphone is blocked inside this preview frame. Open NEHA AI in Chrome (or your Android APK) to talk hands-free!'
                : 'Microphone permission was denied. Please allow Microphone access in app/browser settings and tap START again.',
              actionLink: inIframe
                ? { label: 'Open NEHA AI in Chrome', url: window.location.href, kind: 'web' }
                : undefined,
            });
            stopAll();
            return;
          }
          preferFallbackSttRef.current = true;
          startSpeechRecognitionFallback();
        }
      })();
      return;
    }

    startSpeechRecognitionFallback();
  }, [appendMessage, sendToNeha, startSpeechRecognitionFallback, stopAll, stopRecorderOnly]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  const handleToggleStartStop = useCallback(() => {
    if (isActive) {
      userStoppedManuallyRef.current = true;
      wakeActiveRef.current = false;
      stopAll();
      return;
    }

    if (!getSpeechRecognitionCtor() && !canUseMediaRecorder()) {
      appendMessage({
        role: 'system',
        text: 'Voice input is unavailable in this browser. Type your message in the box below to chat with NEHA.',
      });
      setStatusText('Text mode ready');
      return;
    }

    userStoppedManuallyRef.current = false;
    preferFallbackSttRef.current = false;
    sttFallbackTriedRef.current = false;
    const nextToken = sessionTokenRef.current + 1;
    sessionTokenRef.current = nextToken;
    wakeActiveRef.current = true; // Tapping START wakes conversation immediately
    isActiveRef.current = true;
    setIsActive(true);
    setOrbState('listening');
    setStatusText('Listening… Speak now!');

    startListening();

    // Only start separate desktop equalizer when using SpeechRecognition fallback
    // (MediaRecorder mode drives audioLevel from its own single mic stream).
    if (!(navigator.onLine && canUseMediaRecorder())) {
      void startMicMeter(nextToken);
    }
  }, [appendMessage, isActive, startListening, startMicMeter, stopAll]);

  // Hands-free wake-word auto-start: when Voice Guardian is ON, start listening
  // automatically on open (or on first page interaction if browser requires a gesture).
  useEffect(() => {
    if (!voiceSettings.voiceGuardian) {
      userStoppedManuallyRef.current = false;
      return;
    }
    if (screen !== 'main' || isActive || userStoppedManuallyRef.current) return;
    if (!getSpeechRecognitionCtor() && !canUseMediaRecorder()) return;

    const autoBegin = () => {
      if (isActiveRef.current || !voiceSettingsRef.current.voiceGuardian || userStoppedManuallyRef.current) return;
      const nextToken = sessionTokenRef.current + 1;
      sessionTokenRef.current = nextToken;
      wakeActiveRef.current = false;
      isActiveRef.current = true;
      setIsActive(true);
      setOrbState('listening');
      setStatusText('Say "Neha" to wake…');
      startListeningRef.current();
      if (!(navigator.onLine && canUseMediaRecorder())) {
        void startMicMeter(nextToken);
      }
    };

    const timer = window.setTimeout(autoBegin, 500);
    const onFirstTap = () => autoBegin();
    window.addEventListener('pointerdown', onFirstTap, { once: true });

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', onFirstTap);
    };
  }, [screen, voiceSettings.voiceGuardian, isActive, startMicMeter]);

  const handleAuthenticate = ({
    authMethod,
    name,
    email,
  }: {
    authMethod: AuthMethod;
    name?: string;
    email?: string;
  }) => {
    const next: UserProfile = {
      name: name || '',
      gender: '',
      caste: '',
      age: '',
      email,
      authMethod,
      profileCompleted: false,
    };
    setProfile(next);
    setScreen('profile');
  };

  const handleSaveProfile = (updated: UserProfile) => {
    setProfile(updated);
    if (screen === 'profile') {
      setScreen('main');
    }
  };

  const handleLogout = () => {
    stopAll();
    setProfile(null);
    setScreen('login');
  };

  const handleAnalyzeAttachment = (prompt: string, attachment: FileAttachmentPayload) => {
    setScreen('main');
    sendToNeha(prompt, attachment);
  };

  if (screen === 'login' || !profile) {
    return <LoginScreen onAuthenticate={handleAuthenticate} />;
  }

  if (screen === 'profile') {
    return <ProfileSetupScreen initialProfile={profile} onSave={handleSaveProfile} />;
  }

  return (
    <>
      {screen === 'main' ? (
        <MainAssistantScreen
          userName={profile.name}
          orbState={orbState}
          isActive={isActive}
          audioLevel={audioLevel}
          statusText={statusText}
          interimTranscript={interimTranscript}
          messages={messages}
          weather={weather}
          weatherLoading={weatherLoading}
          weatherError={weatherError}
          onRefreshWeather={() => {
            void refreshWeather();
          }}
          onSearchWeatherCity={(city) => {
            void handleSearchWeatherCity(city);
          }}
          onToggleStartStop={handleToggleStartStop}
          onOpenSettings={(tab) => {
            setSettingsTab(tab || 'general');
            setScreen('settings');
          }}
          onOpenCamera={() => {
            setCameraFacing('environment');
            setCameraOpen(true);
          }}
          onTakeScreenshot={() => {
            void takeScreenshot();
          }}
          onClearTranscript={() => setMessages([])}
          onSubmitTextFallback={(text, attachment, inlineTask) =>
            sendToNeha(text, attachment, inlineTask)
          }
          speechSupported={speechSupported}
          torchOn={torchOn}
          onTurnOffTorch={turnOffFlashlight}
          customAvatar={customAvatar}
          onOpenMediaStudio={(sec) => {
            setMediaSection(sec || 'image_gen');
            setScreen('media_studio');
          }}
        />
      ) : screen === 'media_studio' ? (
        <MediaStudioScreen
          initialSection={mediaSection}
          onBack={() => setScreen('main')}
          onSendToChat={(text, mediaPreview) => {
            appendMessage({
              role: 'assistant',
              text,
              mediaPreview,
            });
          }}
        />
      ) : screen === 'local_llms' ? (
        <LocalLlmManagerScreen
          onBack={() => {
            setSettingsTab('local_llms');
            setScreen('settings');
          }}
          onOpenChatWithModel={(modelId) => {
            setChatInitialModel(modelId);
            setScreen('chat_screen');
          }}
        />
      ) : screen === 'chat_screen' ? (
        <NehaChatScreen
          initialModelSelection={chatInitialModel}
          onBack={() => {
            setSettingsTab('chat');
            setScreen('settings');
          }}
          onOpenLocalLlms={() => setScreen('local_llms')}
          onOpenMediaStudio={(sec) => {
            setMediaSection(sec || 'image_gen');
            setScreen('media_studio');
          }}
        />
      ) : screen === 'topic_explain' ? (
        <TopicExplainScreen
          onBack={() => {
            setSettingsTab('topic_explain');
            setScreen('settings');
          }}
        />
      ) : (
        <SettingsScreen
          initialTab={settingsTab}
          profile={profile}
          voiceSettings={voiceSettings}
          availableVoices={availableVoices}
          touchGuardActive={touchGuardActive}
          touchGuardSettings={touchGuardSettings}
          intruderCaptures={intruderCaptures}
          ownerVoiceProfile={ownerVoiceProfile}
          ownerVoiceOnly={ownerVoiceOnly}
          authorizedVoices={authorizedVoices}
          voicePolicy={voicePolicy}
          onSaveAuthorizedVoices={setAuthorizedVoices}
          onChangeVoicePolicy={setVoicePolicy}
          aiMode={aiMode}
          offlineModelId={offlineModelId}
          onChangeAiMode={setAiMode}
          onSelectOfflineModel={setOfflineModelId}
          customAvatar={customAvatar}
          onSaveCustomAvatar={async (next) => {
            if (customAvatar.dataUrl && customAvatar.dataUrl.startsWith('blob:') && customAvatar.dataUrl !== next.dataUrl) {
              URL.revokeObjectURL(customAvatar.dataUrl);
            }
            await saveCustomAvatar(next);
            saveCustomAvatarMeta(next);
            setCustomAvatar(next);
          }}
          themeConfig={themeConfig}
          onChangeTheme={(next) => {
            setThemeConfig(next);
            saveThemeConfig(next);
            applyThemeToDocument(next);
          }}
          onOpenMediaStudio={(sec) => {
            setMediaSection(sec || 'image_gen');
            setScreen('media_studio');
          }}
          onOpenLocalLlms={() => setScreen('local_llms')}
          onOpenChatScreen={() => {
            setChatInitialModel(undefined);
            setScreen('chat_screen');
          }}
          onOpenTopicExplain={() => setScreen('topic_explain')}
          memories={memories}
          reminders={reminders}
          healthStatus={healthStatus}
          onBack={() => setScreen('main')}
          onRefreshHealth={refreshHealth}
          onUpdateVoiceSettings={setVoiceSettings}
          onToggleTouchGuard={setTouchGuardActive}
          onUpdateTouchGuardSettings={setTouchGuardSettings}
          onDeleteIntruderCapture={(id) =>
            setIntruderCaptures((prev) => prev.filter((item) => item.id !== id))
          }
          onClearIntruderCaptures={() => setIntruderCaptures([])}
          onSaveOwnerVoiceProfile={setOwnerVoiceProfile}
          onToggleOwnerVoiceOnly={setOwnerVoiceOnly}
          onAddMemory={(text) =>
            setMemories((prev) => [
              { id: makeId('mem'), text, createdAt: new Date().toLocaleDateString() },
              ...prev,
            ])
          }
          onDeleteMemory={(id) => setMemories((prev) => prev.filter((m) => m.id !== id))}
          onClearTranscript={() => setMessages([])}
          onAddReminder={(title, kind, triggerAt) =>
            setReminders((prev) => [
              {
                id: makeId('rem'),
                title,
                kind,
                triggerAt,
                triggered: false,
                createdAt: Date.now(),
              },
              ...prev,
            ])
          }
          onDeleteReminder={(id) => setReminders((prev) => prev.filter((r) => r.id !== id))}
          onSaveProfile={handleSaveProfile}
          onLogout={handleLogout}
          onAnalyzeAttachment={handleAnalyzeAttachment}
        />
      )}

      <TouchGuardOverlay
        active={touchGuardActive}
        settings={touchGuardSettings}
        onIntruderDetected={(capture) => {
          setIntruderCaptures((prev) => [capture, ...prev].slice(0, 10));
        }}
        onUnlock={(hadAlert) => {
          setTouchGuardActive(false);
          if (hadAlert) {
            showToast({
              title: 'Intruder alert recorded',
              body: 'Open Settings > Touch Guard to inspect the captured photo and timestamp.',
            });
            setSettingsTab('guard');
            setScreen('settings');
          }
        }}
      />

      <CameraModal
        open={cameraOpen}
        initialFacing={cameraFacing}
        onClose={() => setCameraOpen(false)}
        onAnalyzePhoto={handleAnalyzeAttachment}
      />

      {pendingPermission ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="neha-perm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#040511]/75 p-4 backdrop-blur-sm"
        >
          <div className="neha-3d-card w-full max-w-sm rounded-3xl p-5 text-slate-100">
            <div className="flex items-start gap-3">
              <div className="neha-3d-inset flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-cyan-300">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="neha-perm-title" className="text-sm font-bold text-slate-50">
                  {pendingPermission.title}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  {pendingPermission.body}
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const label = pendingPermission.title;
                  setPendingPermission(null);
                  appendMessage({
                    role: 'system',
                    text: `Cancelled (${label}). You did not allow this action.`,
                  });
                }}
                className="neha-3d-btn min-h-[40px] rounded-xl px-4 text-xs font-semibold text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const approved = pendingPermission.action;
                  setPendingPermission(null);
                  const link = executeAction(approved);
                  if (link) {
                    showToast({
                      title: 'Approved',
                      body: `Tap below to open ${link.label}.`,
                      linkUrl: link.url,
                      linkLabel: link.label,
                    });
                    appendMessage({
                      role: 'assistant',
                      text: `Permission granted! Tap below to continue.`,
                      actionLink: link,
                    });
                  }
                }}
                className="neha-3d-btn-cyan min-h-[40px] rounded-xl px-5 text-xs font-bold"
              >
                Allow
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className="neha-3d-card fixed bottom-5 right-5 z-40 flex max-w-sm items-start gap-3 rounded-2xl p-4 text-slate-100 backdrop-blur-md"
        >
          <Bell className="mt-0.5 h-5 w-5 shrink-0 text-cyan-300" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-slate-50">{toast.title}</div>
            <p className="mt-0.5 text-xs text-slate-300">{toast.body}</p>
            {toast.linkUrl && sanitizeActionUrl(toast.linkUrl) ? (
              <a
                href={sanitizeActionUrl(toast.linkUrl) || '#'}
                target={toast.linkUrl.startsWith('tel:') ? undefined : '_blank'}
                rel={toast.linkUrl.startsWith('tel:') ? undefined : 'noopener noreferrer'}
                className="neha-3d-btn-cyan mt-2 inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold"
              >
                <span>{toast.linkLabel || 'Open link'}</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="neha-3d-btn inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}
    </>
  );
}
