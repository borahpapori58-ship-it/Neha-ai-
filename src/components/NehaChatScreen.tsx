import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  Camera,
  Check,
  Copy,
  Download,
  Edit3,
  FileText,
  Image as ImageIcon,
  Menu,
  Mic,
  MicOff,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Share2,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { MessageContent } from './MessageContent';
import {
  createNewThread,
  deriveThreadTitle,
  exportThreadsAsJson,
  loadChatSettings,
  loadChatThreads,
  saveChatSettings,
  saveChatThreads,
  type ChatMessageItem,
  type ChatSettings,
  type ChatThread,
} from '../utils/chatStore';
import {
  getAllCatalogModels,
  loadLocalModelRecords,
  routePromptToActiveModels,
} from '../utils/localLlmStore';
import { runOfflineBrain } from '../utils/offlineBrain';
import {
  callNativeDirectChat,
  callNativeTts,
  isNativeAndroid,
  loadNativeChatThreads,
  playNativeAudio,
  saveNativeChatThreads,
  speakNativeTts,
  stopNativeAudio,
} from '../utils/nativeBridge';
import type { FileAttachmentPayload, MediaStudioSection } from '../types';

interface NehaChatScreenProps {
  onBack: () => void;
  initialModelSelection?: string;
  onOpenLocalLlms?: () => void;
  onOpenMediaStudio?: (section?: MediaStudioSection) => void;
}

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecCtor(): (new () => SpeechRecLike) | null {
  const w = window as Window & {
    SpeechRecognition?: new () => SpeechRecLike;
    webkitSpeechRecognition?: new () => SpeechRecLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function NehaChatScreen({
  onBack,
  initialModelSelection,
  onOpenLocalLlms,
  onOpenMediaStudio,
}: NehaChatScreenProps) {
  const [threads, setThreads] = useState<ChatThread[]>(() => {
    if (isNativeAndroid()) {
      const raw = loadNativeChatThreads();
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as ChatThread[];
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        } catch {
          // fall back
        }
      }
    }
    return loadChatThreads();
  });
  const [activeId, setActiveId] = useState<string>(() => threads[0]?.id || '');
  const [settings, setSettings] = useState<ChatSettings>(() => loadChatSettings());

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState<FileAttachmentPayload | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  // Voice input & TTS
  const [listening, setListening] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const recRef = useRef<SpeechRecLike | null>(null);
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const camInputRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const catalog = useMemo(() => getAllCatalogModels(), []);
  const modelRecords = useMemo(() => loadLocalModelRecords(), []);
  const installedLocalModels = useMemo(
    () => catalog.filter((m) => ['INSTALLED', 'RUNNING'].includes(modelRecords[m.id]?.state || '')),
    [catalog, modelRecords]
  );

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeId) || threads[0],
    [threads, activeId]
  );

  useEffect(() => {
    if (!activeId && threads[0]) setActiveId(threads[0].id);
  }, [activeId, threads]);

  useEffect(() => {
    if (initialModelSelection && activeThread) {
      setThreads((prev) =>
        prev.map((t) => (t.id === activeThread.id ? { ...t, modelSelection: initialModelSelection } : t))
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialModelSelection]);

  useEffect(() => {
    if (!settings.saveHistoryLocally) return;
    saveChatThreads(threads);
    if (isNativeAndroid()) {
      saveNativeChatThreads(JSON.stringify(threads.slice(0, 40)));
    }
  }, [threads, settings.saveHistoryLocally]);

  useEffect(() => {
    saveChatSettings(settings);
  }, [settings]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeThread?.messages.length, liveTranscript]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      recRef.current?.stop();
      stopAllSpeech();
    };
  }, []);

  const stopAllSpeech = () => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
      } catch {
        // ignore
      }
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    if (isNativeAndroid()) stopNativeAudio();
    setSpeakingMsgId(null);
  };

  const speakText = async (msgId: string, text: string) => {
    if (speakingMsgId === msgId) {
      stopAllSpeech();
      return;
    }
    stopAllSpeech();
    const clean = text.replace(/```[\s\S]*?```/g, ' Code snippet shown on screen. ').replace(/[#*_`]/g, '').trim().slice(0, 1200);
    if (!clean) return;
    setSpeakingMsgId(msgId);
    const lang = settings.defaultLanguage === 'auto' ? 'hi-IN' : settings.defaultLanguage;

    try {
      if (isNativeAndroid()) {
        const res = await callNativeTts({ text: clean, language: lang, tone: 'normal' });
        if (res.ok && res.audioBase64) {
          await playNativeAudio(res.audioBase64, res.mimeType || 'audio/wav', 1.0);
        } else {
          await speakNativeTts(clean, lang, 0.98, 1.04);
        }
        setSpeakingMsgId(null);
        return;
      }

      if (navigator.onLine) {
        const resp = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: clean, language: lang, tone: 'normal' }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { audioBase64?: string; mimeType?: string };
          if (data.audioBase64) {
            const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
            audioRef.current = audio;
            audio.onended = () => setSpeakingMsgId(null);
            audio.onerror = () => setSpeakingMsgId(null);
            await audio.play();
            return;
          }
        }
      }
    } catch {
      // fall through to browser speech
    }

    if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = lang;
      u.onend = () => setSpeakingMsgId(null);
      u.onerror = () => setSpeakingMsgId(null);
      window.speechSynthesis.speak(u);
    } else {
      setSpeakingMsgId(null);
    }
  };

  const handleNewChat = () => {
    const fresh = createNewThread(settings.defaultProvider);
    setThreads((prev) => [fresh, ...prev]);
    setActiveId(fresh.id);
    setSidebarOpen(false);
    setAttachment(null);
    setDraft('');
  };

  const handleDeleteThread = (id: string) => {
    setThreads((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (next.length === 0) {
        const fresh = createNewThread(settings.defaultProvider);
        setActiveId(fresh.id);
        return [fresh];
      }
      if (activeId === id) setActiveId(next[0].id);
      return next;
    });
    setDeleteConfirmId(null);
  };

  const handleExport = () => {
    const blob = new Blob([exportThreadsAsJson(threads)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `neha-chat-history-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice('Exported all chat conversations as JSON.');
  };

  const handleFilePick = (file: File | undefined, kind: 'image' | 'video' | 'document') => {
    if (!file) return;
    const sizeLabel =
      file.size >= 1024 * 1024
        ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(file.size / 1024))} KB`;
    const isText =
      file.type.startsWith('text/') ||
      /\.(txt|md|csv|json|xml|java|py|js|ts|html|css|sql|kt|c|cpp)$/i.test(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      if (isText) {
        setAttachment({
          name: file.name,
          mimeType: file.type || 'text/plain',
          textContent: result,
          sizeLabel,
        });
      } else {
        const base64Data = result.includes(',') ? result.split(',')[1] : result;
        setAttachment({
          name: file.name,
          mimeType: file.type || (kind === 'image' ? 'image/jpeg' : 'application/octet-stream'),
          base64Data,
          sizeLabel,
        });
      }
      setAttachOpen(false);
    };
    reader.onerror = () => {
      setNotice('Could not read that file on this device. Free up memory and retry.');
    };
    if (isText) reader.readAsText(file);
    else reader.readAsDataURL(file);
  };

  const toggleVoiceInput = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      if (liveTranscript.trim()) {
        setDraft((prev) => `${prev ? `${prev} ` : ''}${liveTranscript.trim()}`);
      }
      setLiveTranscript('');
      return;
    }
    const Ctor = getSpeechRecCtor();
    if (!Ctor) {
      setNotice('Live speech recognition is unavailable in this browser.');
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = settings.defaultLanguage === 'auto' ? 'hi-IN' : settings.defaultLanguage;
      rec.interimResults = true;
      rec.continuous = true;
      let finalText = '';
      rec.onresult = (ev) => {
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const chunk = ev.results[i][0]?.transcript || '';
          if (ev.results[i].isFinal) finalText += `${chunk} `;
          else interim += chunk;
        }
        setLiveTranscript(`${finalText}${interim}`.trim());
      };
      rec.onerror = () => {
        setListening(false);
        setLiveTranscript('');
      };
      rec.onend = () => {
        setListening(false);
        if (finalText.trim()) {
          setDraft((prev) => `${prev ? `${prev} ` : ''}${finalText.trim()}`);
        }
        setLiveTranscript('');
      };
      recRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setNotice('Microphone permission is required for voice input.');
    }
  };

  const sendMessage = async (overrideText?: string, overrideAttach?: FileAttachmentPayload | null) => {
    const thread = activeThread;
    if (!thread || isGenerating) return;
    const text = (overrideText ?? draft).trim();
    const att = overrideAttach !== undefined ? overrideAttach : attachment;
    if (!text && !att) return;

    const userMsg: ChatMessageItem = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: text || `Analyze attached file: ${att?.name}`,
      timestamp: Date.now(),
      attachmentName: att?.name,
      attachmentKind: att?.mimeType?.startsWith('image/')
        ? 'image'
        : att?.mimeType?.startsWith('video/')
        ? 'video'
        : 'document',
      attachmentDataUrl:
        att?.mimeType?.startsWith('image/') && att.base64Data
          ? `data:${att.mimeType};base64,${att.base64Data}`
          : undefined,
    };

    const asstId = `a_${Date.now() + 1}`;
    const placeholder: ChatMessageItem = {
      id: asstId,
      role: 'assistant',
      text: '',
      timestamp: Date.now(),
      streaming: true,
      modelUsed: 'Routing…',
    };

    const historyPayload = thread.messages
      .filter((m) => !m.streaming && m.text.trim())
      .slice(-14)
      .map((m) => ({ role: m.role, text: m.text }));

    setThreads((prev) =>
      prev.map((t) =>
        t.id === thread.id
          ? {
              ...t,
              title: t.messages.length === 0 ? deriveThreadTitle(userMsg.text) : t.title,
              updatedAt: Date.now(),
              messages: [...t.messages, userMsg, placeholder],
            }
          : t
      )
    );
    if (overrideText === undefined) setDraft('');
    if (overrideAttach === undefined) setAttachment(null);
    setIsGenerating(true);
    setNotice('');

    const patchAssistant = (patch: Partial<ChatMessageItem>) => {
      setThreads((prev) =>
        prev.map((t) =>
          t.id === thread.id
            ? {
                ...t,
                updatedAt: Date.now(),
                messages: t.messages.map((m) => (m.id === asstId ? { ...m, ...patch } : m)),
              }
            : t
        )
      );
    };

    const selection = thread.modelSelection || settings.defaultProvider;
    const isLocalExplicit =
      selection === 'local_offline' ||
      selection === 'multi_local' ||
      catalog.some((m) => m.id === selection);
    const shouldUseOffline = !navigator.onLine || isLocalExplicit;

    if (shouldUseOffline) {
      const routing = routePromptToActiveModels(userMsg.text, modelRecords, catalog);
      const localNote =
        att?.mimeType?.startsWith('image/') && isLocalExplicit
          ? '\n\n*(Note: Text-only local models cannot inspect images directly. Switch model to **Gemini Online** to analyze photos.)*'
          : '';
      const offlineCtx = {
        profile: null,
        memories: [],
        health: {
          batteryLevel: 'N/A',
          charging: 'Unknown',
          online: navigator.onLine,
          memoryGb: 'N/A',
          storageInfo: 'N/A',
          screen: `${window.innerWidth}x${window.innerHeight}`,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
          platform: navigator.platform || 'Android',
          language: settings.defaultLanguage === 'auto' ? 'hi-IN' : settings.defaultLanguage,
          micPermission: 'unknown',
        },
        weather: null,
        isNative: isNativeAndroid(),
        online: navigator.onLine,
      };
      const offlineAns = runOfflineBrain(userMsg.text, offlineCtx);
      const label =
        selection === 'multi_local'
          ? `Multi-Local (${routing.matchedModels.map((m) => m.name).join(' + ') || 'Offline Brain'})`
          : routing.matchedModels[0]
          ? `Local: ${routing.matchedModels[0].name} (Specialist Engine)`
          : 'Local Offline Specialist Engine';
      const finalText = `${offlineAns.replyText}${localNote}`;
      patchAssistant({ text: finalText, streaming: false, modelUsed: label });
      setIsGenerating(false);
      if (settings.autoSpeakReplies) void speakText(asstId, finalText);
      return;
    }

    // Online Gemini (Free Single Key)
    try {
      if (isNativeAndroid()) {
        const res = await callNativeDirectChat({
          message: userMsg.text,
          history: historyPayload,
          language: settings.defaultLanguage,
          attachment: att || undefined,
        });
        if (!res.ok) {
          patchAssistant({
            text: res.error || 'Could not get reply from Gemini.',
            error: true,
            streaming: false,
            modelUsed: 'Gemini Error',
          });
        } else {
          const txt = res.fullText || '';
          patchAssistant({ text: txt, streaming: false, modelUsed: res.model || 'Gemini Free' });
          if (settings.autoSpeakReplies) void speakText(asstId, txt);
        }
        setIsGenerating(false);
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      const resp = await fetch('/api/chat-screen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          message: userMsg.text,
          history: historyPayload,
          language: settings.defaultLanguage,
          attachment: att || undefined,
        }),
      });
      if (!resp.ok || !resp.body) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        patchAssistant({
          text: err.error || `Request failed (${resp.status}).`,
          error: true,
          streaming: false,
          modelUsed: 'Gemini Error',
        });
        setIsGenerating(false);
        return;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let fullText = '';
      let usedModel = 'gemini-3.5-flash-lite';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const events = buf.split('\n\n');
        buf = events.pop() || '';
        for (const chunk of events) {
          const evMatch = chunk.match(/^event:\s*(.+)$/m);
          const dataMatch = chunk.match(/^data:\s*(.+)$/m);
          if (!evMatch || !dataMatch) continue;
          const evName = evMatch[1].trim();
          const data = JSON.parse(dataMatch[1]) as { text?: string; fullText?: string; model?: string; message?: string };
          if (evName === 'delta' && data.text) {
            fullText += data.text;
            patchAssistant({ text: fullText, streaming: true, modelUsed: usedModel });
          } else if (evName === 'done') {
            fullText = data.fullText || fullText;
            usedModel = data.model || usedModel;
            patchAssistant({ text: fullText, streaming: false, modelUsed: usedModel });
          } else if (evName === 'error') {
            patchAssistant({
              text: data.message || 'Streaming error.',
              error: true,
              streaming: false,
              modelUsed: 'Gemini Error',
            });
          }
        }
      }
      if (fullText && settings.autoSpeakReplies) void speakText(asstId, fullText);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        patchAssistant({ streaming: false, modelUsed: 'Stopped' });
      } else {
        const offlineFallback = runOfflineBrain(userMsg.text, {
          profile: null,
          memories: [],
          health: {
            batteryLevel: 'N/A',
            charging: 'Unknown',
            online: navigator.onLine,
            memoryGb: 'N/A',
            storageInfo: 'N/A',
            screen: `${window.innerWidth}x${window.innerHeight}`,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
            platform: navigator.platform || 'Android',
            language: settings.defaultLanguage === 'auto' ? 'hi-IN' : settings.defaultLanguage,
            micPermission: 'unknown',
          },
          weather: null,
          isNative: isNativeAndroid(),
          online: navigator.onLine,
        });
        patchAssistant({
          text: `${offlineFallback.replyText}\n\n*(Connection interrupted — answered using Offline Specialist Engine)*`,
          streaming: false,
          modelUsed: 'Offline Fallback',
        });
      }
    } finally {
      abortRef.current = null;
      setIsGenerating(false);
    }
  };

  const handleRegenerate = () => {
    if (!activeThread || isGenerating) return;
    const lastUser = [...activeThread.messages].reverse().find((m) => m.role === 'user');
    if (lastUser) void sendMessage(lastUser.text, null);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
  };

  const handleShare = async (text: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'NEHA AI Chat', text });
      } catch {
        // ignore cancel
      }
    } else {
      await handleCopy('share', text);
      setNotice('Copied response to clipboard for sharing.');
    }
  };

  const filteredThreads = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) => t.title.toLowerCase().includes(q) || t.messages.some((m) => m.text.toLowerCase().includes(q))
    );
  }, [threads, historySearch]);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#050614] text-slate-100">
      {/* Hidden file inputs */}
      <input ref={imgInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { handleFilePick(e.target.files?.[0], 'image'); e.target.value = ''; }} />
      <input ref={docInputRef} type="file" accept=".pdf,.txt,.md,.csv,.json,.xml,.java,.py,.js,.ts,.html,.css,.sql,application/pdf,text/*" className="hidden" onChange={(e) => { handleFilePick(e.target.files?.[0], 'document'); e.target.value = ''; }} />
      <input ref={camInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { handleFilePick(e.target.files?.[0], 'image'); e.target.value = ''; }} />

      {/* Header */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-sky-400/25 bg-[#050614]/95 px-3 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="neha-3d-btn inline-flex h-10 w-10 items-center justify-center rounded-xl text-sky-100"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="Chat history"
            className="neha-3d-btn inline-flex h-10 w-10 items-center justify-center rounded-xl text-sky-100 lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display neha-title-glow truncate text-base font-bold text-white sm:text-lg">
              NEHA CHAT
            </h1>
            <p className="truncate text-[10px] text-cyan-200/80">{activeThread?.title || 'New Chat'}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={activeThread?.modelSelection || settings.defaultProvider}
            onChange={(e) => {
              const val = e.target.value;
              setThreads((prev) =>
                prev.map((t) => (t.id === activeThread?.id ? { ...t, modelSelection: val } : t))
              );
            }}
            className="neha-3d-inset max-w-[160px] rounded-xl px-2.5 py-2 text-[11px] font-semibold text-cyan-200 focus:outline-none sm:max-w-[210px]"
          >
            <option value="auto">Auto (Smart Route)</option>
            <option value="gemini_online">Gemini Online (Free Key)</option>
            <option value="local_offline">Offline Specialist (Local)</option>
            <option value="multi_local">Multi-Model Local Mode</option>
            {installedLocalModels.map((m) => (
              <option key={m.id} value={m.id}>
                Local: {m.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleNewChat}
            title="New Chat"
            className="neha-3d-btn-accent inline-flex h-10 items-center gap-1 rounded-xl px-3 text-xs font-bold text-white"
          >
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">New Chat</span>
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            aria-label="Chat settings"
            className="neha-3d-btn inline-flex h-10 w-10 items-center justify-center rounded-xl text-sky-100"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Sidebar / History */}
        <aside
          className={`${sidebarOpen ? 'flex' : 'hidden'} absolute inset-y-0 left-0 z-30 w-72 flex-col border-r border-sky-400/25 bg-[#080b1f] p-3 lg:static lg:flex`}
        >
          <div className="mb-2 flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search chats…"
                className="neha-3d-inset min-h-[36px] w-full rounded-xl pl-8 pr-2 text-xs text-white placeholder:text-slate-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleExport}
              title="Export chats JSON"
              className="neha-3d-btn inline-flex h-9 w-9 items-center justify-center rounded-xl text-cyan-200"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="neha-scroll flex-1 space-y-1.5 overflow-y-auto pr-1">
            {filteredThreads.map((t) => {
              const isSelected = t.id === activeThread?.id;
              return (
                <div
                  key={t.id}
                  className={`rounded-xl border p-2.5 transition ${
                    isSelected
                      ? 'border-cyan-400/50 bg-cyan-950/35'
                      : 'border-sky-400/15 bg-slate-900/40 hover:border-sky-400/35'
                  }`}
                >
                  {renamingId === t.id ? (
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            setThreads((prev) =>
                              prev.map((x) => (x.id === t.id ? { ...x, title: renameDraft.trim() || x.title } : x))
                            );
                            setRenamingId(null);
                          }
                        }}
                        autoFocus
                        className="neha-3d-inset flex-1 rounded px-2 py-1 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setThreads((prev) =>
                            prev.map((x) => (x.id === t.id ? { ...x, title: renameDraft.trim() || x.title } : x))
                          );
                          setRenamingId(null);
                        }}
                        className="neha-3d-btn-cyan rounded px-2 text-[10px] font-bold"
                      >
                        OK
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveId(t.id);
                          setSidebarOpen(false);
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-xs font-semibold text-slate-100">{t.title}</p>
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          {t.messages.length} msgs · {formatTime(t.updatedAt)}
                        </p>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(t.id);
                            setRenameDraft(t.title);
                          }}
                          aria-label="Rename chat"
                          className="rounded p-1 text-slate-400 hover:text-cyan-200"
                        >
                          <Edit3 className="h-3 w-3" />
                        </button>
                        {deleteConfirmId === t.id ? (
                          <button
                            type="button"
                            onClick={() => handleDeleteThread(t.id)}
                            className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white"
                          >
                            Del
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(t.id)}
                            aria-label="Delete chat"
                            className="rounded p-1 text-slate-400 hover:text-rose-300"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {onOpenLocalLlms ? (
            <button
              type="button"
              onClick={onOpenLocalLlms}
              className="neha-3d-btn mt-2 min-h-[38px] rounded-xl text-[11px] font-semibold text-cyan-200"
            >
              Manage Local Models ({installedLocalModels.length})
            </button>
          ) : null}
        </aside>

        {/* Main Chat Area */}
        <section className="relative flex min-w-0 flex-1 flex-col">
          {settingsOpen ? (
            <div className="border-b border-sky-400/25 bg-[#0b102b] p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-cyan-200">Chat Settings</h2>
                <button type="button" onClick={() => setSettingsOpen(false)} className="text-slate-300 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                <div>
                  <label className="text-slate-400">Default Provider</label>
                  <select
                    value={settings.defaultProvider}
                    onChange={(e) => setSettings({ ...settings, defaultProvider: e.target.value as ChatSettings['defaultProvider'] })}
                    className="neha-3d-inset mt-1 w-full rounded-xl px-2.5 py-2 text-white"
                  >
                    <option value="auto">Auto (Smart Route)</option>
                    <option value="gemini_online">Gemini Online (Free)</option>
                    <option value="local_offline">Offline Local Specialist</option>
                    <option value="multi_local">Multi-Model Local</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-400">Reply Language</label>
                  <select
                    value={settings.defaultLanguage}
                    onChange={(e) => setSettings({ ...settings, defaultLanguage: e.target.value })}
                    className="neha-3d-inset mt-1 w-full rounded-xl px-2.5 py-2 text-white"
                  >
                    <option value="auto">Auto-detect</option>
                    <option value="hi-IN">Hindi / Hinglish</option>
                    <option value="en-IN">English (India)</option>
                    <option value="as-IN">Assamese (অসমীয়া)</option>
                    <option value="bn-IN">Bengali (বাংলা)</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 pt-4 text-slate-200">
                  <input
                    type="checkbox"
                    checked={settings.autoSpeakReplies}
                    onChange={(e) => setSettings({ ...settings, autoSpeakReplies: e.target.checked })}
                    className="h-4 w-4 accent-cyan-400"
                  />
                  <span>Auto-speak replies (Voice)</span>
                </label>
              </div>
            </div>
          ) : null}

          {notice ? (
            <div className="flex items-center justify-between border-b border-fuchsia-400/30 bg-fuchsia-950/30 px-4 py-2 text-xs text-fuchsia-100">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice('')}><X className="h-3.5 w-3.5" /></button>
            </div>
          ) : null}

          <div
            ref={scrollBoxRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              setShowScrollBottom(el.scrollHeight - el.scrollTop - el.clientHeight > 140);
            }}
            className="neha-scroll flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-8"
          >
            {activeThread && activeThread.messages.length === 0 ? (
              <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center text-center">
                <h2 className="font-display neha-title-glow text-2xl font-bold text-white">
                  Ask NEHA Anything
                </h2>
                <p className="mt-1.5 text-xs text-slate-400">
                  Independent ChatGPT-style workspace — works online with your single free Gemini key or offline with Local AI.
                </p>
                <div className="mt-5 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {[
                    'Write a clean Python function to check prime numbers',
                    'Photosynthesis ko simple Hindi mein samjhao',
                    'Translate "Good morning, how are you?" into Assamese & Bengali',
                    'Create a 7-day study timetable for Class 10 exams',
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage(prompt, null)}
                      className="neha-3d-card rounded-2xl p-3 text-left text-xs text-sky-100 hover:border-cyan-400/50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {activeThread?.messages.map((m) => {
              const isUser = m.role === 'user';
              return (
                <div key={m.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm sm:max-w-[80%] ${
                      isUser
                        ? 'border border-fuchsia-400/40 bg-gradient-to-br from-fuchsia-900/55 to-indigo-900/55 text-white'
                        : m.error
                        ? 'border border-rose-400/40 bg-rose-950/40 text-rose-100'
                        : 'neha-3d-card text-slate-100'
                    }`}
                  >
                    {m.attachmentName ? (
                      <div className="mb-2">
                        {m.attachmentDataUrl ? (
                          <img src={m.attachmentDataUrl} alt={m.attachmentName} className="max-h-56 rounded-xl object-contain" />
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-950/40 px-2 py-1 text-[11px] text-sky-200">
                            <FileText className="h-3 w-3" />
                            {m.attachmentName}
                          </span>
                        )}
                      </div>
                    ) : null}

                    {isUser ? (
                      <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                    ) : (
                      <MessageContent
                        text={m.text || (m.streaming ? 'Thinking…' : '')}
                        onAskNeha={(p) => void sendMessage(p, null)}
                      />
                    )}

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-1.5 text-[10px] text-slate-400">
                      <span>
                        {formatTime(m.timestamp)} {!isUser && m.modelUsed ? `· ${m.modelUsed}` : ''}
                      </span>
                      {!isUser && !m.streaming && m.text ? (
                        <div className="flex items-center gap-1.5">
                          <button type="button" onClick={() => void speakText(m.id, m.text)} title="Read aloud" className="hover:text-cyan-200">
                            {speakingMsgId === m.id ? <VolumeX className="h-3.5 w-3.5 text-amber-300" /> : <Volume2 className="h-3.5 w-3.5" />}
                          </button>
                          <button type="button" onClick={() => void handleCopy(m.id, m.text)} title="Copy" className="hover:text-cyan-200">
                            {copiedId === m.id ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
                          </button>
                          <button type="button" onClick={() => void handleShare(m.text)} title="Share" className="hover:text-cyan-200">
                            <Share2 className="h-3.5 w-3.5" />
                          </button>
                          <button type="button" onClick={handleRegenerate} title="Regenerate" className="hover:text-cyan-200">
                            <RefreshCw className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}

            {liveTranscript ? (
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl border border-cyan-400/50 bg-cyan-950/35 px-4 py-2 text-xs italic text-cyan-100">
                  Live Voice: {liveTranscript}
                </div>
              </div>
            ) : null}
            <div ref={endRef} />
          </div>

          {showScrollBottom ? (
            <button
              type="button"
              onClick={() => endRef.current?.scrollIntoView({ behavior: 'smooth' })}
              aria-label="Scroll to latest"
              className="neha-3d-btn absolute bottom-24 right-5 flex h-9 w-9 items-center justify-center rounded-full text-cyan-200"
            >
              <ArrowDown className="h-4 w-4" />
            </button>
          ) : null}

          {/* Attachment Popover */}
          {attachOpen ? (
            <div className="grid grid-cols-2 gap-2 border-t border-sky-400/25 bg-[#0b102b] p-3 sm:grid-cols-4">
              <button type="button" onClick={() => imgInputRef.current?.click()} className="neha-3d-btn flex min-h-[42px] items-center justify-center gap-2 rounded-xl text-xs font-semibold text-sky-100">
                <ImageIcon className="h-4 w-4 text-fuchsia-300" />
                <span>Image</span>
              </button>
              <button type="button" onClick={() => docInputRef.current?.click()} className="neha-3d-btn flex min-h-[42px] items-center justify-center gap-2 rounded-xl text-xs font-semibold text-sky-100">
                <FileText className="h-4 w-4 text-cyan-300" />
                <span>Document</span>
              </button>
              <button type="button" onClick={() => camInputRef.current?.click()} className="neha-3d-btn flex min-h-[42px] items-center justify-center gap-2 rounded-xl text-xs font-semibold text-sky-100">
                <Camera className="h-4 w-4 text-pink-300" />
                <span>Camera</span>
              </button>
              {onOpenMediaStudio ? (
                <button type="button" onClick={() => onOpenMediaStudio('image_gen')} className="neha-3d-btn-accent flex min-h-[42px] items-center justify-center gap-2 rounded-xl text-xs font-bold text-white">
                  <span>Media Studio</span>
                </button>
              ) : null}
            </div>
          ) : null}

          {/* Pending attachment chip */}
          {attachment ? (
            <div className="flex items-center justify-between border-t border-sky-400/20 bg-sky-950/30 px-4 py-1.5 text-xs text-cyan-200">
              <span className="truncate">{attachment.name} ({attachment.sizeLabel})</span>
              <button type="button" onClick={() => setAttachment(null)}><X className="h-3.5 w-3.5" /></button>
            </div>
          ) : null}

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="flex shrink-0 items-center gap-2 border-t border-sky-400/25 bg-[#080c20] px-3 py-3 sm:px-5"
          >
            <button
              type="button"
              onClick={() => setAttachOpen((v) => !v)}
              aria-label="Attach"
              className="neha-3d-btn inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sky-200"
            >
              <Plus className={`h-5 w-5 transition-transform ${attachOpen ? 'rotate-45' : ''}`} />
            </button>
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Message NEHA Chat…"
              className="neha-3d-inset min-h-[44px] flex-1 rounded-xl px-4 text-sm text-white placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={toggleVoiceInput}
              aria-label="Voice input"
              className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                listening ? 'neha-stop-pill text-white' : 'neha-3d-btn text-cyan-200'
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            {isGenerating ? (
              <button
                type="button"
                onClick={() => {
                  abortRef.current?.abort();
                  setIsGenerating(false);
                }}
                aria-label="Stop generating"
                className="neha-stop-pill inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white"
              >
                <Square className="h-4 w-4 fill-white" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!draft.trim() && !attachment}
                aria-label="Send"
                className="neha-3d-btn-accent inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white disabled:opacity-45"
              >
                <Send className="h-4 w-4" />
              </button>
            )}
          </form>
        </section>
      </div>
    </div>
  );
}
