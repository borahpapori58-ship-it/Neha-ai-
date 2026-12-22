import { useEffect, useRef, useState } from 'react';
import {
  BatteryCharging,
  BatteryFull,
  BookOpen,
  Calendar,
  Camera,
  Clock,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Code2,
  Cpu,
  Crown,
  Droplets,
  ExternalLink,
  FileText,
  Flashlight,
  HardDrive,
  Heart,
  Image as ImageIcon,
  MapPin,
  MessageCircle,
  Mic,
  MonitorDown,
  Moon,
  Paperclip,
  Phone,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Square,
  Sun,
  Trash2,
  Video,
  Wind,
  X,
} from 'lucide-react';
import { MessageContent } from './MessageContent';
import { readDeviceHealth } from '../utils/deviceHealth';
import { sanitizeActionUrl } from '../utils/commandRouter';
import type {
  DeviceHealthSnapshot,
  FileAttachmentPayload,
  OrbState,
  SettingsTab,
  TranscriptMessage,
  WeatherSnapshot,
} from '../types';

interface MainAssistantScreenProps {
  userName?: string;
  orbState: OrbState;
  isActive: boolean;
  audioLevel: number;
  statusText: string;
  interimTranscript: string;
  messages: TranscriptMessage[];
  weather: WeatherSnapshot | null;
  weatherLoading: boolean;
  weatherError: string | null;
  onRefreshWeather: () => void;
  onSearchWeatherCity: (city: string) => void;
  onToggleStartStop: () => void;
  onOpenSettings: (tab?: SettingsTab) => void;
  onOpenCamera: () => void;
  onTakeScreenshot: () => void;
  onClearTranscript: () => void;
  onSubmitTextFallback: (text: string, attachment?: FileAttachmentPayload) => void;
  speechSupported: boolean;
  torchOn?: boolean;
  onTurnOffTorch?: () => void;
}

function getTimeGreeting(now: Date): string {
  const h = now.getHours();
  if (h >= 5 && h < 12) return 'Good Morning';
  if (h >= 12 && h < 14) return 'Good Noon';
  if (h >= 14 && h < 17) return 'Good Afternoon';
  if (h >= 17 && h < 21) return 'Good Evening';
  return 'Good Night';
}

function formatClockParts(now: Date) {
  const weekday = now.toLocaleDateString('en-US', { weekday: 'long' });
  const day = now.getDate();
  const month = now.toLocaleDateString('en-US', { month: 'long' });
  const year = now.getFullYear();
  const hours24 = now.getHours();
  const isDaytime = hours24 >= 6 && hours24 < 18;
  const ampm = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const hh = String(hours12).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');

  return {
    greeting: getTimeGreeting(now),
    weekday,
    dateLine: `${day} ${month} ${year}`,
    timeLine: `${hh}:${mm}:${ss} ${ampm}`,
    isDaytime,
  };
}

function WeatherConditionIcon({ code, isDay }: { code: number; isDay: boolean }) {
  if (code >= 95) return <CloudLightning className="h-5 w-5 shrink-0 text-amber-300" />;
  if (code >= 71 && code <= 86) return <CloudSnow className="h-5 w-5 shrink-0 text-sky-200" />;
  if (code >= 61 && code <= 67) return <CloudRain className="h-5 w-5 shrink-0 text-sky-300" />;
  if (code >= 51 && code <= 57) return <CloudDrizzle className="h-5 w-5 shrink-0 text-cyan-300" />;
  if (code === 45 || code === 48) return <CloudFog className="h-5 w-5 shrink-0 text-slate-300" />;
  if (code >= 2 && code <= 3) return <Cloud className="h-5 w-5 shrink-0 text-sky-200" />;
  return isDay ? (
    <Sun className="h-5 w-5 shrink-0 text-amber-300 drop-shadow-[0_0_8px_rgba(252,211,77,0.75)]" />
  ) : (
    <Moon className="h-5 w-5 shrink-0 text-indigo-300 drop-shadow-[0_0_8px_rgba(165,180,252,0.75)]" />
  );
}

const LEFT_BAR_HEIGHTS = [14, 24, 34, 20, 40, 26, 16];
const RIGHT_BAR_HEIGHTS = [16, 26, 40, 20, 34, 24, 14];
const MINI_BAR_HEIGHTS = [8, 14, 18, 12, 8];

function EqualizerSide({
  heights,
  active,
  audioLevel,
}: {
  heights: number[];
  active: boolean;
  audioLevel: number;
}) {
  return (
    <div className="hidden items-center gap-[5px] sm:flex" aria-hidden="true">
      {heights.map((baseH, idx) => {
        const dynamicScale = active ? Math.max(0.42, Math.min(1.35, 0.58 + audioLevel * 0.9)) : 1;
        const barHeight = Math.round(baseH * dynamicScale);
        return (
          <span
            key={idx}
            style={{
              height: `${barHeight}px`,
              animationDelay: `${idx * 0.09}s`,
            }}
            className={`w-[3.5px] rounded-full bg-gradient-to-t from-blue-400 via-cyan-300 to-fuchsia-400 shadow-[0_0_8px_rgba(232,121,249,0.6)] transition-[height] duration-100 ${
              active ? 'neha-eq-bar-active' : 'neha-eq-bar'
            }`}
          />
        );
      })}
    </div>
  );
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MainAssistantScreen({
  userName,
  orbState,
  isActive,
  audioLevel,
  statusText,
  interimTranscript,
  messages,
  weather,
  weatherLoading,
  weatherError,
  onRefreshWeather,
  onSearchWeatherCity,
  onToggleStartStop,
  onOpenSettings,
  onOpenCamera,
  onTakeScreenshot,
  onClearTranscript,
  onSubmitTextFallback,
  speechSupported,
  torchOn = false,
  onTurnOffTorch,
}: MainAssistantScreenProps) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [draft, setDraft] = useState('');
  const [health, setHealth] = useState<DeviceHealthSnapshot | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<FileAttachmentPayload | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [cityPickerOpen, setCityPickerOpen] = useState(false);
  const [cityDraft, setCityDraft] = useState('');

  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    const load = () => {
      readDeviceHealth()
        .then((snap) => {
          if (active) setHealth(snap);
        })
        .catch(() => {});
    };
    load();
    const interval = window.setInterval(load, 15000);
    window.addEventListener('online', load);
    window.addEventListener('offline', load);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('online', load);
      window.removeEventListener('offline', load);
    };
  }, []);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, interimTranscript, statusText]);

  const clock = formatClockParts(now);
  const displayName = userName?.trim() || 'Friend';

  const portraitStateClass =
    orbState === 'listening'
      ? 'neha-portrait-listening'
      : orbState === 'thinking'
      ? 'neha-portrait-thinking'
      : orbState === 'speaking'
      ? 'neha-portrait-speaking'
      : '';

  const liveFooterText =
    orbState === 'listening'
      ? 'Listening… Speak now!'
      : orbState === 'thinking'
      ? 'Thinking… Preparing reply'
      : orbState === 'speaking'
      ? 'Neha is speaking…'
      : speechSupported
      ? statusText === 'Ready'
        ? 'Ready — Tap START to speak!'
        : statusText
      : 'Type a message below to chat with Neha';

  const handleFileSelected = (file: File | undefined) => {
    if (!file) return;
    setAttachError(null);
    if (file.size > 7 * 1024 * 1024) {
      setAttachError('File is larger than 7 MB. Please choose a smaller photo, video, PDF, or doc.');
      return;
    }
    const mime = file.type || 'application/octet-stream';
    const isTextLike =
      mime.startsWith('text/') ||
      mime === 'application/json' ||
      /\.(txt|md|csv|json|xml|java|js|ts|tsx|jsx|py|html|css|sql|kt|c|cpp|go|rs|php|sh)$/i.test(
        file.name
      );

    const reader = new FileReader();
    reader.onerror = () => {
      setAttachError('Could not read that file. Please try again.');
    };
    if (isTextLike) {
      reader.onload = () => {
        setPendingAttachment({
          name: file.name,
          mimeType: mime.startsWith('text/') ? mime : 'text/plain',
          textContent: String(reader.result || '').slice(0, 60000),
          sizeLabel: formatFileSize(file.size),
        });
        setAttachOpen(false);
        inputRef.current?.focus();
      };
      reader.readAsText(file);
    } else {
      reader.onload = () => {
        const result = String(reader.result || '');
        const base64Data = result.includes(',') ? result.split(',')[1] : result;
        setPendingAttachment({
          name: file.name,
          mimeType: mime,
          base64Data,
          sizeLabel: formatFileSize(file.size),
        });
        setAttachOpen(false);
        inputRef.current?.focus();
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned && !pendingAttachment) return;
    const mime = pendingAttachment?.mimeType || '';
    const promptToSend =
      cleaned ||
      (mime.startsWith('image/')
        ? 'Please describe and analyze this image.'
        : mime.startsWith('video/')
        ? 'Please watch and analyze this video in detail.'
        : mime.startsWith('audio/')
        ? 'Please listen to, transcribe, and summarize this audio.'
        : 'Please summarize and analyze this attached file.');
    onSubmitTextFallback(promptToSend, pendingAttachment || undefined);
    setDraft('');
    setPendingAttachment(null);
    setAttachError(null);
    setAttachOpen(false);
  };

  const handleCitySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = cityDraft.trim();
    if (!q) return;
    onSearchWeatherCity(q);
    setCityDraft('');
    setCityPickerOpen(false);
  };

  return (
    <main className="relative flex min-h-screen w-full flex-col overflow-x-hidden bg-[#050614] text-slate-100">
      {/* Ambient midnight indigo + magenta-blue lighting backdrop */}
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(circle at 22% 18%, rgba(168, 85, 247, 0.22), transparent 44%), radial-gradient(circle at 80% 24%, rgba(37, 99, 235, 0.22), transparent 46%), radial-gradient(circle at 50% 88%, rgba(14, 165, 233, 0.16), transparent 52%)',
        }}
        aria-hidden="true"
      />

      {/* Hidden native file inputs for Attach / Add (Photos, Videos, Audio, PDF/Docs/Cloud Files) */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFileSelected(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          handleFileSelected(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,.txt,.md,.csv,.json,.xml,.java,.js,.ts,.tsx,.jsx,.py,.html,.css,.sql,.kt,.c,.cpp,.go,.rs,.php,.sh,application/pdf,text/*,image/*,video/*,audio/*"
        className="hidden"
        onChange={(e) => {
          handleFileSelected(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-3 px-4 pt-3 pb-4 sm:gap-3.5 sm:px-6 sm:pt-4 sm:pb-6">
        {/* Topmost Time Greeting & Stylish User Name + Circular Settings Button */}
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 pr-14">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-cyan-300/95 sm:text-xs">
              {clock.greeting}
            </p>
            <p className="font-script neha-script-glow -mt-0.5 truncate bg-gradient-to-r from-fuchsia-300 via-pink-200 to-cyan-200 bg-clip-text text-2xl font-bold leading-tight text-transparent sm:text-3xl">
              {displayName}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onOpenSettings('general')}
            aria-label="Open Settings"
            title="Settings"
            className="flex shrink-0 flex-col items-center gap-0.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <span className="neha-settings-ring flex h-11 w-11 items-center justify-center rounded-full text-sky-100 transition-transform duration-150 hover:scale-105 active:scale-95 sm:h-12 sm:w-12">
              <Settings className="h-5 w-5 drop-shadow-[0_0_8px_rgba(56,189,248,0.85)] sm:h-6 sm:w-6" />
            </span>
            <span className="text-[10px] font-medium tracking-wide text-sky-100/95 sm:text-[11px]">
              Settings
            </span>
          </button>
        </div>

        {/* Glowing Brand Header */}
        <header className="relative -mt-2 flex items-center justify-center sm:-mt-3">
          <div className="neha-banner-glow relative flex min-w-[230px] flex-col items-center rounded-full px-8 pt-2 pb-2 text-center sm:min-w-[320px] sm:px-12">
            <Crown
              className="-mt-4 mb-0.5 h-5 w-5 text-fuchsia-400 drop-shadow-[0_0_12px_rgba(232,121,249,0.9)] sm:h-6 sm:w-6"
              aria-hidden="true"
            />
            <h1 className="font-display neha-title-glow text-2xl font-bold italic tracking-[0.06em] text-white sm:text-3xl">
              NEHA AI
            </h1>
            <p className="font-script neha-script-glow -mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-fuchsia-100 sm:text-base">
              <span>Your Smart Companion</span>
              <Heart className="h-3 w-3 fill-pink-500 text-pink-400" aria-hidden="true" />
            </p>
          </div>
        </header>

        {/* Live Date | Day | Time Capsule Bar (taps into Alarms & Reminders) */}
        <button
          type="button"
          onClick={() => onOpenSettings('alarms')}
          title="Open Alarms & Reminders"
          className="neha-neon-panel grid w-full grid-cols-3 items-center divide-x divide-sky-400/35 rounded-2xl px-2 py-2 text-left transition-colors hover:border-cyan-300/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 sm:px-5 sm:py-2.5"
        >
          <div className="flex items-center justify-center gap-2 pr-2 sm:justify-start sm:gap-3 sm:pr-4">
            <Calendar className="h-4 w-4 shrink-0 text-sky-300 drop-shadow-[0_0_8px_rgba(56,189,248,0.75)] sm:h-5 sm:w-5" />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[11px] font-semibold text-sky-100 sm:text-sm">
                {clock.weekday},
              </div>
              <div className="font-mono-tabular truncate text-[10px] text-slate-300 sm:text-xs">
                {clock.dateLine}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 px-2 sm:gap-2.5 sm:px-4">
            {clock.isDaytime ? (
              <Sun className="h-4 w-4 shrink-0 text-amber-300 drop-shadow-[0_0_10px_rgba(252,211,77,0.8)] sm:h-5 sm:w-5" />
            ) : (
              <Moon className="h-4 w-4 shrink-0 text-indigo-300 drop-shadow-[0_0_10px_rgba(165,180,252,0.8)] sm:h-5 sm:w-5" />
            )}
            <div className="min-w-0 leading-tight">
              <div className="text-[11px] font-semibold text-sky-100 sm:text-sm">
                {clock.isDaytime ? 'Day' : 'Night'}
              </div>
              <div className="truncate text-[10px] text-slate-300 sm:text-xs">
                {clock.weekday}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 pl-2 sm:justify-end sm:gap-3 sm:pl-4">
            <Clock className="h-4 w-4 shrink-0 text-sky-300 drop-shadow-[0_0_8px_rgba(56,189,248,0.75)] sm:h-5 sm:w-5" />
            <span
              className="font-mono-tabular whitespace-nowrap text-[11px] font-semibold text-white sm:text-base"
              aria-live="off"
            >
              {clock.timeLine}
            </span>
          </div>
        </button>

        {/* Full Live Weather Status Bar */}
        <section
          aria-label="Live weather status"
          className="neha-neon-panel rounded-2xl px-3.5 py-2 sm:px-5 sm:py-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              {weather ? (
                <WeatherConditionIcon code={weather.code} isDay={weather.isDay} />
              ) : (
                <Cloud className="h-5 w-5 shrink-0 text-sky-300" />
              )}
              <div className="min-w-0">
                {weather ? (
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 leading-tight">
                    <span className="font-mono-tabular text-sm font-bold text-white sm:text-base">
                      {weather.temperatureC}°C
                    </span>
                    <span className="text-xs font-medium text-cyan-200">
                      {weather.condition}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-300">
                      <MapPin className="h-3 w-3 text-fuchsia-300" />
                      {weather.city}
                    </span>
                  </div>
                ) : weatherLoading ? (
                  <span className="text-xs text-sky-200">Fetching live weather…</span>
                ) : (
                  <span className="text-xs text-slate-300">
                    {weatherError || 'Tap Set City or GPS for live weather'}
                  </span>
                )}
                {weather ? (
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-300">
                    <span>Feels {weather.feelsLikeC}°C</span>
                    <span className="inline-flex items-center gap-1">
                      <Droplets className="h-3 w-3 text-sky-300" />
                      {weather.humidity}%
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Wind className="h-3 w-3 text-cyan-300" />
                      {weather.windKmh} km/h
                    </span>
                    <span className="font-mono-tabular text-slate-300">
                      H {weather.tempMaxC}° / L {weather.tempMinC}°
                    </span>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCityPickerOpen((v) => !v)}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-sky-400/30 px-2.5 text-[11px] font-medium text-sky-200 transition-colors hover:border-cyan-300 hover:text-white"
              >
                <MapPin className="h-3 w-3" />
                <span>{weather ? 'City' : 'Set City'}</span>
              </button>
              <button
                type="button"
                onClick={onRefreshWeather}
                aria-label="Refresh weather"
                title="Refresh live weather"
                className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-sky-400/30 text-sky-200 transition-colors hover:border-cyan-300 hover:text-white"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${weatherLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {cityPickerOpen ? (
            <form onSubmit={handleCitySubmit} className="mt-2.5 flex items-center gap-2 border-t border-sky-400/20 pt-2.5">
              <input
                type="text"
                value={cityDraft}
                onChange={(e) => setCityDraft(e.target.value)}
                placeholder="Enter city (e.g. Guwahati, Delhi, Mumbai)…"
                aria-label="City name"
                className="min-h-[36px] flex-1 rounded-xl border border-sky-400/30 bg-[#06091A] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!cityDraft.trim()}
                className="inline-flex min-h-[36px] items-center rounded-xl bg-cyan-500 px-3 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setCityPickerOpen(false)}
                aria-label="Close city input"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </form>
          ) : null}
        </section>

        {/* Central Responsive Stage: Neha Portrait + START/STOP & Live Conversation */}
        <div className="grid grid-cols-1 content-start gap-4 lg:flex-1 lg:grid-cols-[minmax(420px,1.08fr)_minmax(380px,1fr)] lg:items-stretch lg:gap-6">
          {/* Portrait & Hero START / STOP Control */}
          <section className="flex flex-col items-center justify-between gap-3">
            <div className="relative flex w-full flex-col items-center">
              <div
                className={`neha-portrait-frame relative w-full overflow-hidden rounded-3xl bg-[#0B0D24] transition-all duration-300 ${portraitStateClass}`}
              >
                <img
                  src="/assets/neha-portrait.jpg"
                  alt="Neha AI companion smiling inside a glowing purple and blue room"
                  className="block aspect-[868/616] w-full object-cover object-top select-none"
                />
                <div
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#050614]/90 via-[#050614]/35 to-transparent"
                  aria-hidden="true"
                />
              </div>

              {/* Hero Combined START / STOP Pill overlapping bottom edge with flanking soundwaves */}
              <div className="relative z-10 -mt-8 flex items-center justify-center gap-4 sm:-mt-9 sm:gap-5">
                <EqualizerSide
                  heights={LEFT_BAR_HEIGHTS}
                  active={orbState === 'listening' || orbState === 'speaking' || orbState === 'thinking'}
                  audioLevel={audioLevel}
                />

                <button
                  type="button"
                  onClick={onToggleStartStop}
                  aria-pressed={isActive}
                  className={`flex min-h-[58px] min-w-[206px] items-center justify-center gap-3 rounded-full px-8 py-3 font-display text-xl font-bold italic tracking-[0.08em] text-white transition-all duration-200 hover:brightness-110 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#050614] sm:min-h-[64px] sm:min-w-[238px] sm:text-2xl ${
                    isActive ? 'neha-stop-pill' : 'neha-start-pill'
                  }`}
                >
                  {isActive ? (
                    <Square className="h-5 w-5 fill-white text-white sm:h-6 sm:w-6" />
                  ) : (
                    <Mic className="h-6 w-6 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.7)] sm:h-7 sm:w-7" />
                  )}
                  <span>{isActive ? 'STOP' : 'START'}</span>
                </button>

                <EqualizerSide
                  heights={RIGHT_BAR_HEIGHTS}
                  active={orbState === 'listening' || orbState === 'speaking' || orbState === 'thinking'}
                  audioLevel={audioLevel}
                />
              </div>
            </div>
          </section>

          {/* Live Conversation Transcript Card */}
          <section
            aria-label="Live conversation transcript"
            className="neha-neon-panel relative flex h-[310px] min-h-0 flex-col overflow-hidden rounded-2xl sm:h-[350px] lg:h-full lg:min-h-[420px]"
          >
            <div className="flex items-center justify-between gap-2 border-b border-sky-400/25 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <MessageCircle className="h-4 w-4 text-sky-300 drop-shadow-[0_0_8px_rgba(56,189,248,0.85)] sm:h-5 sm:w-5" />
                <h2 className="font-display text-sm font-semibold text-sky-200 sm:text-base">
                  Live Conversation
                </h2>
              </div>

              <div className="flex items-center gap-1.5">
                {torchOn && onTurnOffTorch ? (
                  <button
                    type="button"
                    onClick={onTurnOffTorch}
                    title="Turn off flashlight"
                    aria-label="Turn off flashlight"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/20 px-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/30"
                  >
                    <Flashlight className="h-3.5 w-3.5" />
                    <span>Torch ON</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setAttachOpen((v) => !v)}
                  title="Attach photo, PDF, doc, or tools"
                  aria-label="Attach photo, PDF, doc, or tools"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sky-300/85 transition-colors hover:bg-sky-500/15 hover:text-cyan-200"
                >
                  <Paperclip className="h-4 w-4" />
                </button>
                {messages.length > 0 ? (
                  <button
                    type="button"
                    onClick={onClearTranscript}
                    title="Clear conversation"
                    aria-label="Clear conversation"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
            </div>

            {/* Scrollable Messages */}
            <div className="neha-scroll flex-1 space-y-2.5 overflow-y-auto px-4 py-3 text-sm">
              {messages.length === 0 && !interimTranscript ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <p className="max-w-xs text-sm text-slate-300/90">
                    Tap <span className="font-semibold text-cyan-300">START</span> and talk to Neha in English, Hindi, or Assamese.
                  </p>
                  <p className="mt-1.5 text-xs text-slate-400">
                    Use <span className="text-sky-300">+</span> below to attach photos, PDFs, cloud files, camera, or study tools.
                  </p>
                </div>
              ) : null}

              {messages.map((msg) => {
                if (msg.role === 'system') {
                  return (
                    <div
                      key={msg.id}
                      className="rounded-xl border border-amber-400/25 bg-amber-950/25 px-3 py-2 text-xs text-amber-200"
                    >
                      {msg.text}
                    </div>
                  );
                }

                const isNeha = msg.role === 'assistant';
                return (
                  <div
                    key={msg.id}
                    className="grid grid-cols-[78px_52px_1fr] items-baseline gap-x-2 text-xs leading-relaxed sm:grid-cols-[88px_56px_1fr] sm:text-sm"
                  >
                    <span className="font-mono-tabular whitespace-nowrap text-[11px] text-slate-400">
                      {msg.timestamp}
                    </span>
                    <span
                      className={`whitespace-nowrap font-semibold ${
                        isNeha ? 'text-fuchsia-300' : 'text-cyan-300'
                      }`}
                    >
                      {isNeha ? 'Neha' : 'You'} :
                    </span>
                    <div className="min-w-0 text-slate-100">
                      {msg.attachmentName ? (
                        <div className="mb-1 inline-flex items-center gap-1 rounded-md border border-sky-400/30 bg-sky-950/40 px-2 py-0.5 text-[11px] text-sky-200">
                          <FileText className="h-3 w-3" />
                          <span className="max-w-[180px] truncate">{msg.attachmentName}</span>
                        </div>
                      ) : null}
                      <MessageContent
                        text={msg.text || (msg.streaming ? '…' : '')}
                        onAskNeha={(prompt) => onSubmitTextFallback(prompt)}
                      />
                      {msg.actionLink && sanitizeActionUrl(msg.actionLink.url) ? (
                        <div className="mt-2">
                          <a
                            href={sanitizeActionUrl(msg.actionLink.url) || '#'}
                            target={msg.actionLink.kind === 'tel' ? undefined : '_blank'}
                            rel={msg.actionLink.kind === 'tel' ? undefined : 'noopener noreferrer'}
                            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all hover:brightness-110 ${
                              msg.actionLink.kind === 'whatsapp'
                                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                                : msg.actionLink.kind === 'tel'
                                ? 'border-sky-400/50 bg-sky-500/20 text-sky-100'
                                : 'border-fuchsia-400/50 bg-gradient-to-r from-fuchsia-600/35 to-sky-500/35 text-white'
                            }`}
                          >
                            {msg.actionLink.kind === 'tel' ? (
                              <Phone className="h-3.5 w-3.5" />
                            ) : (
                              <ExternalLink className="h-3.5 w-3.5" />
                            )}
                            <span>{msg.actionLink.label}</span>
                          </a>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}

              {interimTranscript ? (
                <div className="grid grid-cols-[78px_52px_1fr] items-baseline gap-x-2 text-xs sm:grid-cols-[88px_56px_1fr] sm:text-sm">
                  <span className="font-mono-tabular text-[11px] text-cyan-300/75">Live</span>
                  <span className="font-semibold text-cyan-300">You :</span>
                  <span className="italic text-cyan-100/90">{interimTranscript}</span>
                </div>
              ) : null}

              <div ref={transcriptEndRef} />
            </div>

            {/* Inline Attach / Add Tool Popover */}
            {attachOpen ? (
              <div className="border-t border-sky-400/25 bg-[#080C22]/98 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-200">
                    Attach / Add Tools
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttachOpen(false)}
                    aria-label="Close attach menu"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    className="flex min-h-[42px] items-center gap-2 rounded-xl border border-sky-400/25 bg-sky-950/35 px-3 text-xs font-medium text-sky-100 hover:border-fuchsia-400/50 hover:bg-sky-900/40"
                  >
                    <ImageIcon className="h-4 w-4 shrink-0 text-fuchsia-300" />
                    <span className="truncate">Photo / Image</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="flex min-h-[42px] items-center gap-2 rounded-xl border border-sky-400/25 bg-sky-950/35 px-3 text-xs font-medium text-sky-100 hover:border-rose-400/50 hover:bg-sky-900/40"
                  >
                    <Video className="h-4 w-4 shrink-0 text-rose-300" />
                    <span className="truncate">Video Analysis</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => docInputRef.current?.click()}
                    className="flex min-h-[42px] items-center gap-2 rounded-xl border border-sky-400/25 bg-sky-950/35 px-3 text-xs font-medium text-sky-100 hover:border-cyan-400/50 hover:bg-sky-900/40"
                  >
                    <FileText className="h-4 w-4 shrink-0 text-cyan-300" />
                    <span className="truncate">PDF / Audio / File</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachOpen(false);
                      onOpenCamera();
                    }}
                    className="flex min-h-[42px] items-center gap-2 rounded-xl border border-sky-400/25 bg-sky-950/35 px-3 text-xs font-medium text-sky-100 hover:border-pink-400/50 hover:bg-sky-900/40"
                  >
                    <Camera className="h-4 w-4 shrink-0 text-pink-300" />
                    <span className="truncate">Live Camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachOpen(false);
                      onTakeScreenshot();
                    }}
                    className="flex min-h-[42px] items-center gap-2 rounded-xl border border-sky-400/25 bg-sky-950/35 px-3 text-xs font-medium text-sky-100 hover:border-amber-400/50 hover:bg-sky-900/40"
                  >
                    <MonitorDown className="h-4 w-4 shrink-0 text-amber-300" />
                    <span className="truncate">Screenshot</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraft('Write runnable HTML/CSS/JS code for ');
                      setAttachOpen(false);
                      inputRef.current?.focus();
                    }}
                    className="flex min-h-[42px] items-center gap-2 rounded-xl border border-sky-400/25 bg-sky-950/35 px-3 text-xs font-medium text-sky-100 hover:border-emerald-400/50 hover:bg-sky-900/40"
                  >
                    <Code2 className="h-4 w-4 shrink-0 text-emerald-300" />
                    <span className="truncate">Write &amp; Run Code</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraft('Explain step by step like a teacher: ');
                      setAttachOpen(false);
                      inputRef.current?.focus();
                    }}
                    className="flex min-h-[42px] items-center gap-2 rounded-xl border border-sky-400/25 bg-sky-950/35 px-3 text-xs font-medium text-sky-100 hover:border-violet-400/50 hover:bg-sky-900/40 sm:col-span-3"
                  >
                    <BookOpen className="h-4 w-4 shrink-0 text-violet-300" />
                    <span className="truncate">Study, Math, Translation &amp; Research Helper</span>
                  </button>
                </div>
                {attachError ? (
                  <p className="mt-2 text-xs text-rose-300">{attachError}</p>
                ) : null}
              </div>
            ) : null}

            {/* Live Status Line inside Transcript Card */}
            <div className="flex items-center justify-center gap-2 border-t border-sky-400/20 bg-sky-950/25 px-4 py-1.5 text-xs text-cyan-200 sm:text-sm">
              <div className="flex items-center gap-[3px]" aria-hidden="true">
                {MINI_BAR_HEIGHTS.map((h, i) => (
                  <span
                    key={i}
                    style={{ height: `${h}px`, animationDelay: `${i * 0.1}s` }}
                    className={`w-[3px] rounded-full bg-gradient-to-t from-cyan-400 to-fuchsia-400 ${
                      orbState !== 'idle' ? 'neha-eq-bar-active' : 'opacity-65'
                    }`}
                  />
                ))}
              </div>
              <span className="font-medium italic">{liveFooterText}</span>
            </div>

            {/* Pending attachment preview chip */}
            {pendingAttachment ? (
              <div className="flex items-center justify-between gap-2 border-t border-sky-400/20 bg-[#070C20] px-3 py-1.5 text-xs text-sky-200">
                <div className="flex min-w-0 items-center gap-2">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-fuchsia-300" />
                  <span className="truncate font-medium">{pendingAttachment.name}</span>
                  <span className="shrink-0 text-[11px] text-slate-400">
                    ({pendingAttachment.sizeLabel})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingAttachment(null)}
                  aria-label="Remove attachment"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:text-rose-300"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}

            {/* Clean inline text input with Attach (+) trigger */}
            <form
              onSubmit={handleSubmit}
              className="flex items-center gap-2 border-t border-sky-400/20 bg-[#06091A]/90 px-3 py-2"
            >
              <button
                type="button"
                onClick={() => setAttachOpen((v) => !v)}
                aria-label="Add attachment or tool"
                title="Attach photo, PDF, doc, or tools"
                className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                  attachOpen
                    ? 'border-fuchsia-400/70 bg-fuchsia-600/25 text-white'
                    : 'border-sky-400/30 bg-sky-950/35 text-sky-200 hover:border-cyan-300 hover:text-white'
                }`}
              >
                <Plus className={`h-4 w-4 transition-transform ${attachOpen ? 'rotate-45' : ''}`} />
              </button>
              <input
                ref={inputRef}
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Type a message or ask Neha…"
                aria-label="Message Neha"
                className="min-h-[38px] flex-1 bg-transparent px-1 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!draft.trim() && !pendingAttachment}
                aria-label="Send message"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-fuchsia-600 to-sky-500 text-white transition-opacity hover:opacity-95 disabled:opacity-35"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </section>
        </div>

        {/* Bottom 3-Segment Live Device Health Strip (clickable -> Settings > Device & Permissions) */}
        <button
          type="button"
          onClick={() => onOpenSettings('device')}
          title="View full Device Health & Permissions"
          className="neha-neon-panel grid w-full grid-cols-3 divide-x divide-sky-400/35 rounded-2xl px-2 py-2 text-left transition-colors hover:border-cyan-300/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 sm:px-6 sm:py-2.5"
        >
          <div className="flex items-center justify-center gap-2 pr-2 sm:gap-3">
            {health?.isCharging ? (
              <BatteryCharging className="h-5 w-5 shrink-0 text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.75)] sm:h-6 sm:w-6" />
            ) : (
              <BatteryFull className="h-5 w-5 shrink-0 text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.7)] sm:h-6 sm:w-6" />
            )}
            <div className="min-w-0 leading-tight">
              <div className="font-mono-tabular truncate text-xs font-bold text-white sm:text-base">
                {health?.batteryShort || '…'}
              </div>
              <div className="truncate text-[10px] text-slate-300 sm:text-xs">
                {health?.batteryStateShort || 'Checking'}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 px-2 sm:gap-3">
            <HardDrive className="h-5 w-5 shrink-0 text-sky-300 drop-shadow-[0_0_8px_rgba(56,189,248,0.75)] sm:h-6 sm:w-6" />
            <div className="min-w-0 leading-tight">
              <div className="font-mono-tabular truncate text-xs font-bold text-white sm:text-base">
                {health?.storageShort || '…'}
              </div>
              <div className="truncate text-[10px] text-slate-300 sm:text-xs">
                Free
              </div>
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 pl-2 sm:gap-3">
            <Cpu className="h-5 w-5 shrink-0 text-sky-300 drop-shadow-[0_0_8px_rgba(56,189,248,0.75)] sm:h-6 sm:w-6" />
            <div className="min-w-0 leading-tight">
              <div className="font-mono-tabular truncate text-xs font-bold text-white sm:text-base">
                {health?.ramShort || '…'}
              </div>
              <div className="truncate text-[10px] text-slate-300 sm:text-xs">
                {health?.ramShort && health.ramShort !== 'N/A' ? 'Memory' : 'RAM'}
              </div>
            </div>
          </div>
        </button>
      </div>
    </main>
  );
}
