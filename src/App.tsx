import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, ExternalLink, X } from 'lucide-react';
import { LoginScreen } from './components/LoginScreen';
import { ProfileSetupScreen } from './components/ProfileSetupScreen';
import { MainAssistantScreen } from './components/MainAssistantScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { TouchGuardOverlay } from './components/TouchGuardOverlay';
import { CameraModal } from './components/CameraModal';
import {
  formatShortTime,
  loadIntruderCaptures,
  loadMemories,
  loadMessages,
  loadOwnerVoiceOnly,
  loadOwnerVoiceProfile,
  loadProfile,
  loadReminders,
  loadTouchGuard,
  loadTouchGuardSettings,
  loadVoiceSettings,
  makeId,
  saveIntruderCaptures,
  saveMemories,
  saveMessages,
  saveOwnerVoiceOnly,
  saveOwnerVoiceProfile,
  saveProfile,
  saveReminders,
  saveTouchGuard,
  saveTouchGuardSettings,
  saveVoiceSettings,
} from './utils/storage';
import { readDeviceHealth } from './utils/deviceHealth';
import {
  cleanTextForSpeech,
  detectTextLanguage,
  pickPreferredFemaleVoice,
  playSoftChime,
} from './utils/audioChime';
import { compareVoiceToOwner, extractVoiceFeatures } from './utils/ownerVoice';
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
  callNativeChat,
  callNativeTts,
  hasNativeApiKey,
  isNativeAndroid,
  setNativeTorch,
} from './utils/nativeBridge';
import type {
  ActionLink,
  AppScreen,
  AuthMethod,
  FileAttachmentPayload,
  IntruderCapture,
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

export default function App() {
  const [profile, setProfile] = useState<UserProfile | null>(() => loadProfile());
  const [screen, setScreen] = useState<AppScreen>(() => {
    const stored = loadProfile();
    if (!stored) return 'login';
    return stored.profileCompleted ? 'main' : 'profile';
  });
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');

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
  const [ownerVoiceOnly, setOwnerVoiceOnly] = useState<boolean>(() => loadOwnerVoiceOnly());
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
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('environment');
  const [torchOn, setTorchOn] = useState(false);
  const [weather, setWeather] = useState<WeatherSnapshot | null>(() => loadCachedWeather());
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  const speechSupported = Boolean(getSpeechRecognitionCtor());

  // Refs to avoid stale closures in speech/stream callbacks
  const isActiveRef = useRef(isActive);
  const voiceSettingsRef = useRef(voiceSettings);
  const profileRef = useRef(profile);
  const memoriesRef = useRef(memories);
  const messagesRef = useRef(messages);
  const voicesRef = useRef(availableVoices);
  const ownerVoiceProfileRef = useRef(ownerVoiceProfile);
  const ownerVoiceOnlyRef = useRef(ownerVoiceOnly);
  const touchGuardActiveRef = useRef(touchGuardActive);
  const weatherRef = useRef(weather);
  const wakeActiveRef = useRef(false);
  const voiceScoresRef = useRef<number[]>([]);
  const userStoppedManuallyRef = useRef(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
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
  }, [cameraOpen, screen]);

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
            if (voiceSettingsRef.current.autoSpeak && 'speechSynthesis' in window) {
              const utt = new SpeechSynthesisUtterance(
                `${r.kind === 'alarm' ? 'Alarm' : 'Reminder'}: ${r.title}`
              );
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
        analyser.fftSize = 1024;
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

          // Best-effort real-time acoustic matching against enrolled owner voice
          if (ownerVoiceOnlyRef.current && ownerVoiceProfileRef.current && !isBusyProcessingRef.current) {
            analyser.getFloatTimeDomainData(timeData);
            const feat = extractVoiceFeatures(timeData, freqData, ctx.sampleRate);
            if (feat) {
              const sim = compareVoiceToOwner(feat, ownerVoiceProfileRef.current);
              voiceScoresRef.current.push(sim);
              if (voiceScoresRef.current.length > 40) voiceScoresRef.current.shift();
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

  const stopAll = useCallback(() => {
    sessionTokenRef.current += 1;
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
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
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    stopMicMeter();
    voiceScoresRef.current = [];
    isBusyProcessingRef.current = false;
    setIsActive(false);
    setInterimTranscript('');
    setOrbState('idle');
    setStatusText('Ready');
  }, [stopMicMeter]);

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

  const handleAction = useCallback(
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
            setMemories((prev) => [
              { id: makeId('mem'), text, createdAt: new Date().toLocaleDateString() },
              ...prev,
            ]);
            showToast({ title: 'Memory saved', body: text });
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
        case 'open_settings': {
          const validTabs: SettingsTab[] = [
            'general',
            'voice',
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

  // Forward ref to allow TTS onend -> restart listening without circular deps
  const startListeningRef = useRef<() => void>(() => {});

  const speakResponse = useCallback(
    async (rawText: string, explicitTone?: NehaTone | null, userPrompt?: string) => {
      const cleaned = cleanTextForSpeech(rawText);
      const shouldSpeak = voiceSettingsRef.current.autoSpeak && cleaned.length > 0;
      const myToken = sessionTokenRef.current;

      const finishCycle = () => {
        isBusyProcessingRef.current = false;
        if (
          isActiveRef.current &&
          (voiceSettingsRef.current.continuousMode || voiceSettingsRef.current.voiceGuardian) &&
          getSpeechRecognitionCtor()
        ) {
          setOrbState('listening');
          setStatusText('Listening… Speak now!');
          restartTimerRef.current = window.setTimeout(() => {
            if (isActiveRef.current && !isBusyProcessingRef.current) {
              startListeningRef.current();
            }
          }, 300);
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
      setOrbState('speaking');
      setStatusText('Speaking…');

      // 1. Primary: real Gemini 3.8 Kore female voice modulated automatically by emotion tone
      try {
        let payload: { audioBase64?: string; mimeType?: string } | null = null;
        if (isNativeAndroid()) {
          const nativeTts = await callNativeTts({
            text: cleaned.slice(0, 1500),
            language: detectedLang,
            tone,
          });
          if (nativeTts.ok && nativeTts.audioBase64) {
            payload = { audioBase64: nativeTts.audioBase64, mimeType: nativeTts.mimeType };
          }
        } else {
          const ttsRes = await fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: cleaned.slice(0, 1500),
              language: detectedLang,
              tone,
            }),
          });
          if (ttsRes.ok) {
            payload = (await ttsRes.json()) as { audioBase64?: string; mimeType?: string };
          }
        }

        if (myToken !== sessionTokenRef.current) return;

        if (payload?.audioBase64) {
          if (activeAudioRef.current) {
            try {
              activeAudioRef.current.pause();
            } catch {
              // ignore
            }
          }
          const audio = new Audio(
            `data:${payload.mimeType || 'audio/wav'};base64,${payload.audioBase64}`
          );
          audio.playbackRate = Math.max(0.8, Math.min(1.25, voiceSettingsRef.current.speechRate));
          activeAudioRef.current = audio;

          await new Promise<void>((resolve) => {
            audio.onended = () => resolve();
            audio.onerror = () => resolve();
            audio.play().catch(() => resolve());
          });

          if (activeAudioRef.current === audio) {
            activeAudioRef.current = null;
          }
          if (myToken !== sessionTokenRef.current) return;
          finishCycle();
          return;
        }
      } catch {
        // Gracefully fall back to language-matched browser female TTS
      }

      if (myToken !== sessionTokenRef.current) return;

      // 2. Fallback: browser SpeechSynthesis matched to the exact detected language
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
        const tuned = getToneFallbackPitchRate(
          tone,
          voiceSettingsRef.current.speechRate,
          voiceSettingsRef.current.speechPitch
        );
        utt.rate = tuned.rate;
        utt.pitch = tuned.pitch;

        utt.onstart = () => {
          setOrbState('speaking');
          setStatusText('Speaking…');
        };
        utt.onend = () => finishCycle();
        utt.onerror = () => finishCycle();

        window.speechSynthesis.speak(utt);
      } catch {
        finishCycle();
      }
    },
    [stopMicMeter]
  );

  const sendToNeha = useCallback(
    async (promptText: string, attachment?: FileAttachmentPayload) => {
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

      // Fast-path instant local execution for direct spoken/typed commands (no attachment)
      if (!attachment) {
        const localHit = matchLocalCommand(cleanedPrompt, {
          health,
          memories: memoriesRef.current,
          voiceSettings: voiceSettingsRef.current,
          touchGuardActive: touchGuardActiveRef.current,
          weather: weatherRef.current,
        });

        if (localHit) {
          if (localHit.action.type === 'clear_transcript') {
            handleAction(localHit.action);
            appendMessage({ role: 'assistant', text: localHit.replyText });
            speakResponse(localHit.replyText, null, cleanedPrompt);
            return;
          }

          appendMessage({ role: 'user', text: cleanedPrompt });
          const derivedLink = handleAction(localHit.action) || localHit.actionLink;
          appendMessage({
            role: 'assistant',
            text: localHit.replyText,
            actionLink: derivedLink,
          });
          speakResponse(localHit.replyText, null, cleanedPrompt);
          return;
        }
      }

      appendMessage({
        role: 'user',
        text: cleanedPrompt,
        attachmentName: attachment?.name,
      });

      const assistantId = appendMessage({
        role: 'assistant',
        text: '',
        streaming: true,
      });

      const historyPayload = messagesRef.current
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .slice(-14)
        .map((m) => ({
          role: m.role as 'user' | 'assistant',
          text: m.text.replace(/\[\[NEHA_ACTION:[\s\S]*?\]\]/g, '').trim(),
        }))
        .filter((m) => m.text.length > 0);

      const now = new Date();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const chatPayload = {
        message: cleanedPrompt,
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
                    setMessages((prev) =>
                      prev.map((m) =>
                        m.id === assistantId ? { ...m, text: visible, streaming: true } : m
                      )
                    );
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

        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, text: cleanText, streaming: false, actionLink: inlineLink }
              : m
          )
        );

        speakResponse(cleanText, tone, cleanedPrompt);
      } catch (err) {
        if (controller.signal.aborted) return;
        const message =
          err instanceof Error ? err.message : 'Network error while reaching Gemini.';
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
    [appendMessage, handleAction, speakResponse, stopMicMeter]
  );

  const startListening = useCallback(() => {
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
    const lang = voiceSettingsRef.current.language;
    rec.lang = lang === 'auto' ? navigator.language || 'en-IN' : lang;

    let finalUtterance = '';

    rec.onresult = (event) => {
      if (token !== sessionTokenRef.current) return;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const chunk = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalUtterance += chunk;
        } else {
          interim += chunk;
        }
      }
      setInterimTranscript(interim.trim());
    };

    rec.onerror = (event) => {
      if (token !== sessionTokenRef.current) return;
      if (event.error === 'aborted') return;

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
      const spoken = finalUtterance.trim();
      const scores = voiceScoresRef.current;
      voiceScoresRef.current = [];

      if (spoken && isActiveRef.current) {
        // Owner-only acoustic verification check (desktop parallel audio stream)
        if (
          ownerVoiceOnlyRef.current &&
          ownerVoiceProfileRef.current &&
          scores.length >= 4
        ) {
          const avgSim = scores.reduce((a, b) => a + b, 0) / scores.length;
          if (avgSim < 0.56) {
            setInterimTranscript('');
            setStatusText('Ignored unrecognized voice');
            restartTimerRef.current = window.setTimeout(() => {
              if (token === sessionTokenRef.current && isActiveRef.current && !isBusyProcessingRef.current) {
                startListening();
              }
            }, 350);
            return;
          }
        }

        // Hands-free wake-word detection when Voice Guardian is ON and not already awake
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
                startListening();
              }
            }, 300);
            return;
          }
          wakeActiveRef.current = true;
        }

        sendToNeha(spoken);
        return;
      }

      if (isActiveRef.current && !isBusyProcessingRef.current) {
        restartTimerRef.current = window.setTimeout(() => {
          if (token === sessionTokenRef.current && isActiveRef.current && !isBusyProcessingRef.current) {
            startListening();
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

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      appendMessage({
        role: 'system',
        text: 'Speech recognition is unavailable in this browser. Type your message in the box below to chat with NEHA.',
      });
      setStatusText('Text mode ready');
      return;
    }

    userStoppedManuallyRef.current = false;
    const nextToken = sessionTokenRef.current + 1;
    sessionTokenRef.current = nextToken;
    wakeActiveRef.current = true; // Tapping START wakes conversation immediately
    isActiveRef.current = true;
    setIsActive(true);
    setOrbState('listening');
    setStatusText('Listening… Speak now!');

    // Start SpeechRecognition synchronously inside the click gesture so mobile browsers
    // honor the user activation and never drop permission state.
    startListening();

    // Launch optional desktop equalizer & owner-voice analyzer AFTER SpeechRecognition starts.
    void startMicMeter(nextToken);
  }, [appendMessage, isActive, startListening, startMicMeter, stopAll]);

  // Hands-free wake-word auto-start: when Voice Guardian is ON, start listening
  // automatically on open (or on first page interaction if browser requires a gesture).
  useEffect(() => {
    if (!voiceSettings.voiceGuardian) {
      userStoppedManuallyRef.current = false;
      return;
    }
    if (screen !== 'main' || isActive || userStoppedManuallyRef.current) return;
    if (!getSpeechRecognitionCtor()) return;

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
      void startMicMeter(nextToken);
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
          onSubmitTextFallback={(text, attachment) => sendToNeha(text, attachment)}
          speechSupported={speechSupported}
          torchOn={torchOn}
          onTurnOffTorch={turnOffFlashlight}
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
