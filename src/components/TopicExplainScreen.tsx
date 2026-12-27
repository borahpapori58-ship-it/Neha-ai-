import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Download,
  HelpCircle,
  History,
  Maximize2,
  MessageCircle,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Send,
  Settings,
  SkipForward,
  Subtitles,
  Trash2,
  X,
} from 'lucide-react';
import { TopicVideoStage, type TopicVideoStageHandle } from './TopicVideoStage';
import {
  loadTopicLessons,
  loadTopicSettings,
  saveTopicLessons,
  saveTopicSettings,
  type TopicDiagramType,
  type TopicLesson,
  type TopicLevel,
  type TopicScene,
  type TopicSettings,
} from '../utils/topicExplainStore';
import {
  callNativeTopicDoubt,
  callNativeTopicOutline,
  callNativeTts,
  isNativeAndroid,
  loadNativeTopicLessons,
  playNativeAudio,
  saveNativeMediaToGallery,
  saveNativeTopicLessons,
  speakNativeTts,
  stopNativeAudio,
} from '../utils/nativeBridge';

interface TopicExplainScreenProps {
  onBack: () => void;
}

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const VALID_DIAGRAMS: TopicDiagramType[] = [
  'concept_map',
  'flow_steps',
  'comparison',
  'cycle',
  'formula_card',
  'timeline',
  'chart_bars',
];

function getRecCtor(): (new () => SpeechRecLike) | null {
  const w = window as Window & {
    SpeechRecognition?: new () => SpeechRecLike;
    webkitSpeechRecognition?: new () => SpeechRecLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function TopicExplainScreen({ onBack }: TopicExplainScreenProps) {
  const [settings, setSettings] = useState<TopicSettings>(() => loadTopicSettings());
  const [lessons, setLessons] = useState<TopicLesson[]>(() => {
    if (isNativeAndroid()) {
      const raw = loadNativeTopicLessons();
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as TopicLesson[];
          if (Array.isArray(parsed)) return parsed;
        } catch {
          // ignore
        }
      }
    }
    return loadTopicLessons();
  });

  const [topicInput, setTopicInput] = useState('');
  const [language, setLanguage] = useState(settings.defaultLanguage);
  const [level, setLevel] = useState<TopicLevel>(settings.defaultLevel);
  const [quality, setQuality] = useState<'720p' | '480p'>(settings.defaultQuality);

  const [loadingOutline, setLoadingOutline] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Draft outline for confirmation before generating/playing video
  const [pendingLesson, setPendingLesson] = useState<TopicLesson | null>(null);
  const [activeLesson, setActiveLesson] = useState<TopicLesson | null>(null);

  const [sceneIdx, setSceneIdx] = useState(0);
  const [sceneProgress, setSceneProgress] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(settings.narrationSpeed);
  const [showSubtitles, setShowSubtitles] = useState(settings.showSubtitles);

  // Checkpoints & doubt solver
  const [checkpointOpen, setCheckpointOpen] = useState(false);
  const [doubtMode, setDoubtMode] = useState(false);
  const [doubtInput, setDoubtInput] = useState('');
  const [doubtLoading, setDoubtLoading] = useState(false);
  const [doubtAnswer, setDoubtAnswer] = useState('');

  // Talk with NEHA drawer
  const [tutorOpen, setTutorOpen] = useState(false);
  const [tutorMessages, setTutorMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);
  const [tutorInput, setTutorInput] = useState('');
  const [tutorLoading, setTutorLoading] = useState(false);

  // Quiz & panels
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [listeningField, setListeningField] = useState<'topic' | 'doubt' | 'tutor' | null>(null);

  const stageRef = useRef<TopicVideoStageHandle | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const animTimerRef = useRef<number | null>(null);
  const passedCheckpointsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    saveTopicLessons(lessons);
    if (isNativeAndroid()) saveNativeTopicLessons(JSON.stringify(lessons.slice(0, 20)));
  }, [lessons]);

  useEffect(() => {
    saveTopicSettings(settings);
  }, [settings]);

  useEffect(() => {
    return () => {
      stopNarration();
      if (animTimerRef.current) window.clearInterval(animTimerRef.current);
    };
  }, []);

  const stopNarration = () => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
      } catch {
        // ignore
      }
      audioRef.current = null;
    }
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    if (isNativeAndroid()) stopNativeAudio();
  };

  const speakNarration = async (text: string, langCode: string, speed: number) => {
    if (!settings.autoSpeakNarration || !text.trim()) return;
    stopNarration();
    try {
      if (isNativeAndroid()) {
        const res = await callNativeTts({ text: text.slice(0, 900), language: langCode, tone: 'normal' });
        if (res.ok && res.audioBase64) {
          await playNativeAudio(res.audioBase64, res.mimeType || 'audio/wav', speed);
        } else {
          await speakNativeTts(text.slice(0, 900), langCode, speed, 1.04);
        }
        return;
      }
      if (navigator.onLine) {
        const resp = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: text.slice(0, 900), language: langCode, tone: 'normal' }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { audioBase64?: string; mimeType?: string };
          if (data.audioBase64) {
            const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
            audio.playbackRate = speed;
            audioRef.current = audio;
            await audio.play();
            return;
          }
        }
      }
    } catch {
      // fall through
    }
    if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(text.slice(0, 900));
      u.lang = langCode;
      u.rate = speed;
      window.speechSynthesis.speak(u);
    }
  };

  // Animation loop for active scene playback
  useEffect(() => {
    if (!isPlaying || !activeLesson || checkpointOpen) {
      if (animTimerRef.current) {
        window.clearInterval(animTimerRef.current);
        animTimerRef.current = null;
      }
      return;
    }
    const scene = activeLesson.scenes[sceneIdx];
    if (!scene) return;
    const durMs = Math.max(6000, (scene.durationSec || 12) * 1000) / playbackSpeed;
    const startTs = Date.now() - sceneProgress * durMs;

    animTimerRef.current = window.setInterval(() => {
      const p = Math.min(1, (Date.now() - startTs) / durMs);
      setSceneProgress(p);
      if (p >= 1) {
        if (animTimerRef.current) window.clearInterval(animTimerRef.current);
        animTimerRef.current = null;
        if (
          settings.autoPauseCheckpoints &&
          scene.checkpointQuestion &&
          !passedCheckpointsRef.current.has(sceneIdx)
        ) {
          setIsPlaying(false);
          setCheckpointOpen(true);
          setDoubtMode(false);
          setDoubtAnswer('');
          void speakNarration(scene.checkpointQuestion, activeLesson.language, playbackSpeed);
          return;
        }
        if (sceneIdx + 1 < activeLesson.scenes.length) {
          const nextIdx = sceneIdx + 1;
          setSceneIdx(nextIdx);
          setSceneProgress(0);
          void speakNarration(activeLesson.scenes[nextIdx].narration, activeLesson.language, playbackSpeed);
        } else {
          setIsPlaying(false);
          setLessons((prev) =>
            prev.map((l) => (l.id === activeLesson.id ? { ...l, completed: true, lastSceneIndex: sceneIdx } : l))
          );
          setNotice('Lesson complete! Check Summary, Key Points & Quiz below.');
        }
      }
    }, 80);

    return () => {
      if (animTimerRef.current) window.clearInterval(animTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, activeLesson, sceneIdx, checkpointOpen, playbackSpeed, settings.autoPauseCheckpoints]);

  const handleGenerateOutline = async (overrideTopic?: string) => {
    const t = (overrideTopic ?? topicInput).trim();
    if (!t) {
      setError('Please enter a topic (e.g., Photosynthesis, Artificial Intelligence, Newton’s Laws).');
      return;
    }
    setError('');
    setNotice('');
    setLoadingOutline(true);
    setPendingLesson(null);
    try {
      const payload = { topic: t, language, level };
      let outline: Record<string, unknown> | undefined;
      if (isNativeAndroid()) {
        const res = await callNativeTopicOutline(payload);
        if (!res.ok) throw new Error(res.error || 'Could not generate outline.');
        outline = res.outline;
      } else {
        const resp = await fetch('/api/topic-explain/outline', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = (await resp.json()) as { ok?: boolean; outline?: Record<string, unknown>; error?: string };
        if (!resp.ok || !data.ok) throw new Error(data.error || 'Could not generate outline.');
        outline = data.outline;
      }
      if (!outline) throw new Error('Empty outline returned.');

      const rawScenes = Array.isArray(outline.scenes) ? (outline.scenes as Array<Record<string, unknown>>) : [];
      const scenes: TopicScene[] = rawScenes.slice(0, 6).map((s, idx) => ({
        id: `sc_${idx}`,
        index: idx,
        title: String(s.title || `Part ${idx + 1}`),
        narration: String(s.narration || ''),
        durationSec: Math.max(8, Math.min(30, Number(s.durationSec) || 14)),
        diagramType: VALID_DIAGRAMS.includes(s.diagramType as TopicDiagramType)
          ? (s.diagramType as TopicDiagramType)
          : VALID_DIAGRAMS[idx % VALID_DIAGRAMS.length],
        nodes: Array.isArray(s.nodes) ? s.nodes.map(String).slice(0, 5) : [String(s.title || t)],
        highlightWords: Array.isArray(s.highlightWords) ? s.highlightWords.map(String).slice(0, 4) : [],
        caption: String(s.caption || s.narration || '').slice(0, 140),
        checkpointQuestion: s.checkpointQuestion ? String(s.checkpointQuestion) : undefined,
      }));

      const lesson: TopicLesson = {
        id: `topic_${Date.now()}`,
        topic: t,
        language,
        level,
        videoQuality: quality,
        videoKind: 'assembled_educational_video',
        overview: String(outline.overview || ''),
        scenes,
        summary: String(outline.summary || ''),
        keyPoints: Array.isArray(outline.keyPoints) ? outline.keyPoints.map(String) : [],
        definitions: Array.isArray(outline.definitions)
          ? (outline.definitions as Array<{ term?: string; meaning?: string }>).map((d) => ({
              term: String(d.term || ''),
              meaning: String(d.meaning || ''),
            }))
          : [],
        practicalExamples: Array.isArray(outline.practicalExamples) ? outline.practicalExamples.map(String) : [],
        quiz: Array.isArray(outline.quiz)
          ? (outline.quiz as Array<{ question?: string; options?: string[]; correctIndex?: number; explanation?: string }>).map((q) => ({
              question: String(q.question || ''),
              options: Array.isArray(q.options) ? q.options.map(String).slice(0, 4) : [],
              correctIndex: Number(q.correctIndex) || 0,
              explanation: String(q.explanation || ''),
            }))
          : [],
        followUpTopics: Array.isArray(outline.followUpTopics) ? outline.followUpTopics.map(String) : [],
        createdAt: Date.now(),
        lastSceneIndex: 0,
        completed: false,
        doubts: [],
      };
      setPendingLesson(lesson);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not analyze topic. Check internet & single Gemini key.');
    } finally {
      setLoadingOutline(false);
    }
  };

  const handleStartLesson = (lesson: TopicLesson, startAt = 0) => {
    setLessons((prev) => (prev.some((l) => l.id === lesson.id) ? prev : [lesson, ...prev]));
    setPendingLesson(null);
    setActiveLesson(lesson);
    setSceneIdx(startAt);
    setSceneProgress(0);
    setCheckpointOpen(false);
    setDoubtMode(false);
    setQuizAnswers({});
    passedCheckpointsRef.current = new Set();
    setIsPlaying(true);
    const sc = lesson.scenes[startAt];
    if (sc) void speakNarration(sc.narration, lesson.language, playbackSpeed);
  };

  const handleAskDoubt = async (question: string, isTutor = false) => {
    if (!activeLesson || !question.trim()) return;
    const sc = activeLesson.scenes[sceneIdx];
    const payload = {
      topic: activeLesson.topic,
      level: activeLesson.level,
      language: activeLesson.language,
      sceneTitle: sc?.title || '',
      sceneNarration: sc?.narration || '',
      question: question.trim(),
      history: isTutor ? tutorMessages.slice(-8) : [],
    };
    if (isTutor) {
      setTutorLoading(true);
      setTutorMessages((prev) => [...prev, { role: 'user', text: question.trim() }]);
      setTutorInput('');
    } else {
      setDoubtLoading(true);
    }

    try {
      let answer = '';
      if (isNativeAndroid()) {
        const res = await callNativeTopicDoubt(payload);
        if (!res.ok) throw new Error(res.error || 'Error answering doubt.');
        answer = res.answer || '';
      } else {
        const resp = await fetch('/api/topic-explain/doubt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = (await resp.json()) as { ok?: boolean; answer?: string; error?: string };
        if (!resp.ok || !data.ok) throw new Error(data.error || 'Error answering doubt.');
        answer = data.answer || '';
      }

      if (isTutor) {
        setTutorMessages((prev) => [...prev, { role: 'assistant', text: answer }]);
      } else {
        setDoubtAnswer(answer);
        setDoubtInput('');
        setLessons((prev) =>
          prev.map((l) =>
            l.id === activeLesson.id
              ? {
                  ...l,
                  doubts: [
                    ...l.doubts,
                    { id: `d_${Date.now()}`, sceneIndex: sceneIdx, question: question.trim(), answer, createdAt: Date.now() },
                  ],
                }
              : l
          )
        );
      }
      void speakNarration(answer, activeLesson.language, playbackSpeed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not reach NEHA teacher.';
      if (isTutor) setTutorMessages((prev) => [...prev, { role: 'assistant', text: msg }]);
      else setDoubtAnswer(msg);
    } finally {
      setDoubtLoading(false);
      setTutorLoading(false);
    }
  };

  const handleVoiceFill = (target: 'topic' | 'doubt' | 'tutor') => {
    const Ctor = getRecCtor();
    if (!Ctor) {
      setError('Voice input is unavailable in this browser.');
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = language;
      rec.interimResults = false;
      setListeningField(target);
      rec.onresult = (ev) => {
        const txt = ev.results[0]?.[0]?.transcript || '';
        if (target === 'topic') setTopicInput(txt);
        else if (target === 'doubt') setDoubtInput(txt);
        else setTutorInput(txt);
      };
      rec.onerror = () => setListeningField(null);
      rec.onend = () => setListeningField(null);
      rec.start();
    } catch {
      setListeningField(null);
    }
  };

  const handleExportVideo = async () => {
    if (!activeLesson || !stageRef.current || exporting) return;
    setExporting(true);
    setExportPct(0);
    setNotice('');
    try {
      const blob = await stageRef.current.exportWebm(activeLesson.scenes, activeLesson.topic, quality, setExportPct);
      const filename = `neha-topic-${activeLesson.topic.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 32)}.webm`;
      if (isNativeAndroid()) {
        const reader = new FileReader();
        reader.onload = () => {
          const base64 = String(reader.result || '').split(',')[1] || '';
          const ok = saveNativeMediaToGallery(base64, 'video/webm', filename);
          setNotice(ok ? `Saved video "${filename}" to Android Gallery!` : 'Video exported (gallery save unavailable).');
        };
        reader.readAsDataURL(blob);
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
        setNotice(`Downloaded real assembled educational video (${filename})!`);
      }
    } catch {
      setError('Could not export WebM video on this browser.');
    } finally {
      setExporting(false);
    }
  };

  const currentScene = activeLesson?.scenes[sceneIdx];

  return (
    <div className="min-h-screen bg-[#050614] text-slate-100">
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/25 bg-[#050614]/95 px-4 py-3 backdrop-blur-md sm:px-8">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => { stopNarration(); onBack(); }} className="neha-3d-btn inline-flex min-h-[42px] items-center gap-2 rounded-full px-4 text-sm font-semibold text-sky-100">
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="font-display neha-title-glow text-lg font-bold text-white sm:text-xl">
              TOPIC EXPLAIN (VIDEO)
            </h1>
            <p className="text-[11px] text-cyan-200/80">
              AI Teacher · Assembled Educational Video + Narration + Doubt Checkpoints · 100% Free
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setHistoryOpen((v) => !v)} className="neha-3d-btn inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-sky-100">
            <History className="h-3.5 w-3.5" />
            <span>History ({lessons.length})</span>
          </button>
          <button type="button" onClick={() => setSettingsOpen((v) => !v)} aria-label="Topic settings" className="neha-3d-btn inline-flex h-[40px] w-[40px] items-center justify-center rounded-xl text-sky-100">
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl space-y-5 px-4 py-5 sm:px-8">
        {settingsOpen ? (
          <section className="neha-3d-card grid grid-cols-1 gap-3 rounded-2xl p-4 text-xs sm:grid-cols-3">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={settings.autoPauseCheckpoints} onChange={(e) => setSettings({ ...settings, autoPauseCheckpoints: e.target.checked })} className="h-4 w-4 accent-cyan-400" />
              <span>Auto-pause at doubt checkpoints</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={settings.autoSpeakNarration} onChange={(e) => setSettings({ ...settings, autoSpeakNarration: e.target.checked })} className="h-4 w-4 accent-cyan-400" />
              <span>Speak narration automatically</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={showSubtitles} onChange={(e) => { setShowSubtitles(e.target.checked); setSettings({ ...settings, showSubtitles: e.target.checked }); }} className="h-4 w-4 accent-cyan-400" />
              <span>Show live subtitles</span>
            </label>
          </section>
        ) : null}

        {historyOpen ? (
          <section className="neha-3d-card space-y-2 rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-cyan-200">Saved Lesson History</h2>
              <button type="button" onClick={() => setHistoryOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            {lessons.length === 0 ? (
              <p className="text-xs text-slate-400">No saved lessons yet.</p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {lessons.map((l) => (
                  <div key={l.id} className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/20 bg-slate-900/50 p-3">
                    <button type="button" onClick={() => { handleStartLesson(l, l.lastSceneIndex || 0); setHistoryOpen(false); }} className="min-w-0 flex-1 text-left">
                      <p className="truncate text-xs font-bold text-white">{l.topic}</p>
                      <p className="text-[10px] text-slate-400">{l.level} · {l.language} · {l.completed ? 'Completed' : 'In Progress'}</p>
                    </button>
                    <button type="button" onClick={() => setLessons((prev) => prev.filter((x) => x.id !== l.id))} className="text-rose-300 hover:text-rose-200">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}

        {/* Topic Input Box */}
        <section className="neha-neon-panel space-y-3 rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap gap-2.5">
            <input
              type="text"
              value={topicInput}
              onChange={(e) => setTopicInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleGenerateOutline()}
              placeholder="Enter any topic (e.g., Photosynthesis, Newton's Laws, AI, Solar System, Fractions)…"
              className="neha-3d-inset min-h-[46px] min-w-[220px] flex-1 rounded-xl px-4 text-sm text-white placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => handleVoiceFill('topic')}
              className={`inline-flex h-[46px] w-[46px] items-center justify-center rounded-xl ${listeningField === 'topic' ? 'neha-stop-pill text-white' : 'neha-3d-btn text-cyan-200'}`}
              aria-label="Speak topic"
            >
              {listeningField === 'topic' ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
            <select value={language} onChange={(e) => setLanguage(e.target.value)} className="neha-3d-inset min-h-[42px] rounded-xl px-3 text-xs text-white">
              <option value="hi-IN">Hindi / Hinglish</option>
              <option value="en-IN">English</option>
              <option value="as-IN">Assamese (অসমীয়া)</option>
              <option value="bn-IN">Bengali (বাংলা)</option>
            </select>
            <select value={level} onChange={(e) => setLevel(e.target.value as TopicLevel)} className="neha-3d-inset min-h-[42px] rounded-xl px-3 text-xs text-white">
              <option value="Beginner">Beginner</option>
              <option value="Intermediate">Intermediate</option>
              <option value="Advanced">Advanced</option>
            </select>
            <select value={quality} onChange={(e) => setQuality(e.target.value as '720p' | '480p')} className="neha-3d-inset min-h-[42px] rounded-xl px-3 text-xs text-white">
              <option value="720p">HD 1280×720</option>
              <option value="480p">Standard 854×480</option>
            </select>
            <button
              type="button"
              disabled={loadingOutline}
              onClick={() => void handleGenerateOutline()}
              className="neha-3d-btn-accent inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold text-white"
            >
              <BookOpen className="h-4 w-4" />
              <span>{loadingOutline ? 'Analyzing…' : 'Start Explanation'}</span>
            </button>
          </div>

          <p className="text-[10px] text-cyan-200/75">
            Transparent mode: Uses your single free Gemini key to build a structured <strong>Assembled Educational Video</strong> (animated Canvas diagrams + live captions + spoken NEHA narration + downloadable WebM video) — zero paid video charges.
          </p>
        </section>

        {error ? <div className="rounded-xl border border-rose-400/40 bg-rose-950/35 px-4 py-2.5 text-xs text-rose-200">{error}</div> : null}
        {notice ? <div className="rounded-xl border border-emerald-400/40 bg-emerald-950/35 px-4 py-2.5 text-xs text-emerald-200">{notice}</div> : null}

        {/* Step 1: Outline Confirmation */}
        {pendingLesson ? (
          <section className="neha-3d-card space-y-4 rounded-2xl p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-cyan-200">Lesson Outline: {pendingLesson.topic}</h2>
                <p className="mt-1 text-xs text-slate-300">{pendingLesson.overview}</p>
              </div>
              <button
                type="button"
                onClick={() => handleStartLesson(pendingLesson, 0)}
                className="neha-3d-btn-cyan inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-xs font-bold"
              >
                <Play className="h-4 w-4" />
                <span>Generate &amp; Start Video Lesson</span>
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
              {pendingLesson.scenes.map((sc) => (
                <div key={sc.id} className="rounded-xl border border-sky-400/20 bg-slate-900/50 p-3 text-xs">
                  <p className="font-bold text-fuchsia-300">Scene {sc.index + 1}</p>
                  <p className="mt-0.5 font-semibold text-white">{sc.title}</p>
                  <p className="mt-1 text-[10px] text-slate-400">{sc.diagramType.replace('_', ' ')} · ~{sc.durationSec}s</p>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* Step 2: Active Video Lesson Player */}
        {activeLesson && currentScene ? (
          <div className="space-y-4">
            <div ref={playerContainerRef} className="relative space-y-3">
              <TopicVideoStage
                ref={stageRef}
                topic={activeLesson.topic}
                scene={currentScene}
                sceneProgress={sceneProgress}
                totalScenes={activeLesson.scenes.length}
                showSubtitles={showSubtitles}
                isPlaying={isPlaying}
                quality={quality}
              />

              {/* Interactive Checkpoint Overlay */}
              {checkpointOpen ? (
                <div className="rounded-2xl border border-fuchsia-400/50 bg-[#0d1233]/95 p-4 shadow-2xl">
                  <div className="flex items-start gap-2.5">
                    <HelpCircle className="mt-0.5 h-5 w-5 shrink-0 text-fuchsia-300" />
                    <div className="min-w-0 flex-1 space-y-3">
                      <p className="text-sm font-bold text-white">
                        NEHA: &ldquo;{currentScene.checkpointQuestion || 'Kya yeh part samajh aaya, ya tumhe koi doubt hai?'}&rdquo;
                      </p>

                      {!doubtMode ? (
                        <div className="flex flex-wrap gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              passedCheckpointsRef.current.add(sceneIdx);
                              setCheckpointOpen(false);
                              if (sceneIdx + 1 < activeLesson.scenes.length) {
                                const nxt = sceneIdx + 1;
                                setSceneIdx(nxt);
                                setSceneProgress(0);
                                setIsPlaying(true);
                                void speakNarration(activeLesson.scenes[nxt].narration, activeLesson.language, playbackSpeed);
                              }
                            }}
                            className="neha-3d-btn-emerald inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            <span>YES, UNDERSTOOD</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => { stopNarration(); setDoubtMode(true); }}
                            className="neha-3d-btn-accent inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold text-white"
                          >
                            <HelpCircle className="h-4 w-4" />
                            <span>I HAVE A DOUBT</span>
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={doubtInput}
                              onChange={(e) => setDoubtInput(e.target.value)}
                              onKeyDown={(e) => e.key === 'Enter' && void handleAskDoubt(doubtInput, false)}
                              placeholder="Type or speak your doubt…"
                              className="neha-3d-inset min-h-[42px] flex-1 rounded-xl px-3.5 text-xs text-white focus:outline-none"
                            />
                            <button type="button" onClick={() => handleVoiceFill('doubt')} className="neha-3d-btn inline-flex h-[42px] w-[42px] items-center justify-center rounded-xl text-cyan-200">
                              <Mic className="h-4 w-4" />
                            </button>
                            <button type="button" disabled={doubtLoading} onClick={() => void handleAskDoubt(doubtInput, false)} className="neha-3d-btn-cyan min-h-[42px] rounded-xl px-4 text-xs font-bold">
                              {doubtLoading ? '…' : 'Ask'}
                            </button>
                          </div>
                          {doubtAnswer ? (
                            <div className="rounded-xl border border-cyan-400/35 bg-cyan-950/35 p-3 text-xs leading-relaxed text-cyan-100">
                              <strong className="text-fuchsia-200">NEHA Teacher:</strong> {doubtAnswer}
                            </div>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => {
                              passedCheckpointsRef.current.add(sceneIdx);
                              setCheckpointOpen(false);
                              setDoubtMode(false);
                              setIsPlaying(true);
                            }}
                            className="neha-3d-btn-emerald min-h-[38px] rounded-xl px-4 text-xs font-bold"
                          >
                            Doubt Cleared · Resume Lesson
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Video Controls */}
              <div className="neha-3d-card flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (isPlaying) {
                        setIsPlaying(false);
                        stopNarration();
                      } else {
                        setIsPlaying(true);
                        void speakNarration(currentScene.narration, activeLesson.language, playbackSpeed);
                      }
                    }}
                    className="neha-3d-btn-cyan inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold"
                  >
                    {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    <span>{isPlaying ? 'Pause' : 'Play'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSceneIdx(0);
                      setSceneProgress(0);
                      passedCheckpointsRef.current.clear();
                      setIsPlaying(true);
                      void speakNarration(activeLesson.scenes[0].narration, activeLesson.language, playbackSpeed);
                    }}
                    aria-label="Restart"
                    className="neha-3d-btn inline-flex h-[38px] w-[38px] items-center justify-center rounded-xl text-sky-100"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nxt = (sceneIdx + 1) % activeLesson.scenes.length;
                      setSceneIdx(nxt);
                      setSceneProgress(0);
                      if (isPlaying) void speakNarration(activeLesson.scenes[nxt].narration, activeLesson.language, playbackSpeed);
                    }}
                    aria-label="Next scene"
                    className="neha-3d-btn inline-flex h-[38px] w-[38px] items-center justify-center rounded-xl text-sky-100"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                  </button>
                  <select
                    value={playbackSpeed}
                    onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                    className="neha-3d-inset min-h-[38px] rounded-xl px-2 text-xs text-white"
                  >
                    <option value={0.75}>0.75×</option>
                    <option value={1}>1×</option>
                    <option value={1.25}>1.25×</option>
                    <option value={1.5}>1.5×</option>
                  </select>
                  <button type="button" onClick={() => setShowSubtitles((v) => !v)} className={`inline-flex h-[38px] items-center gap-1 rounded-xl px-3 text-xs font-semibold ${showSubtitles ? 'neha-3d-btn-accent text-white' : 'neha-3d-btn text-slate-300'}`}>
                    <Subtitles className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => playerContainerRef.current?.requestFullscreen?.().catch(() => {})} aria-label="Fullscreen" className="neha-3d-btn inline-flex h-[38px] w-[38px] items-center justify-center rounded-xl text-sky-100">
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => { setIsPlaying(false); stopNarration(); setTutorOpen((v) => !v); }}
                    className="neha-3d-btn-accent inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold text-white"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>TALK WITH NEHA</span>
                  </button>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExportVideo()}
                    className="neha-3d-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-cyan-200"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{exporting ? `Export ${exportPct}%` : 'Export WebM'}</span>
                  </button>
                </div>
              </div>

              {/* Scene selector pills */}
              <div className="neha-scroll flex gap-2 overflow-x-auto pb-1">
                {activeLesson.scenes.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => {
                      setSceneIdx(sc.index);
                      setSceneProgress(0);
                      setCheckpointOpen(false);
                      void speakNarration(sc.narration, activeLesson.language, playbackSpeed);
                    }}
                    className={`shrink-0 rounded-xl px-3 py-2 text-xs font-semibold ${
                      sc.index === sceneIdx ? 'neha-3d-btn-accent text-white' : 'neha-3d-btn text-slate-300'
                    }`}
                  >
                    {sc.index + 1}. {sc.title}
                  </button>
                ))}
              </div>
            </div>

            {/* TALK WITH NEHA Lesson-Context Tutor */}
            {tutorOpen ? (
              <section className="neha-3d-card space-y-3 rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-fuchsia-200">Talk with NEHA (Lesson Context: {activeLesson.topic})</h3>
                  <button type="button" onClick={() => setTutorOpen(false)}><X className="h-4 w-4" /></button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {['Explain this simpler', 'Give a real-life example', 'Explain in Hindi', 'Ask me a question to test me'].map((chip) => (
                    <button key={chip} type="button" onClick={() => void handleAskDoubt(chip, true)} className="neha-3d-btn rounded-full px-3 py-1 text-[11px] text-cyan-200">
                      {chip}
                    </button>
                  ))}
                </div>
                <div className="neha-scroll max-h-56 space-y-2 overflow-y-auto rounded-xl bg-slate-950/60 p-3 text-xs">
                  {tutorMessages.length === 0 ? <p className="text-slate-400">Ask anything about &ldquo;{currentScene.title}&rdquo; — lesson progress is saved!</p> : null}
                  {tutorMessages.map((tm, i) => (
                    <p key={i} className={tm.role === 'user' ? 'text-right text-fuchsia-200' : 'text-left text-cyan-100'}>
                      <strong>{tm.role === 'user' ? 'You: ' : 'NEHA: '}</strong>{tm.text}
                    </p>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={tutorInput}
                    onChange={(e) => setTutorInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void handleAskDoubt(tutorInput, true)}
                    placeholder="Ask a follow-up question…"
                    className="neha-3d-inset min-h-[42px] flex-1 rounded-xl px-3.5 text-xs text-white"
                  />
                  <button type="button" onClick={() => handleVoiceFill('tutor')} className="neha-3d-btn inline-flex h-[42px] w-[42px] items-center justify-center rounded-xl text-cyan-200">
                    <Mic className="h-4 w-4" />
                  </button>
                  <button type="button" disabled={tutorLoading} onClick={() => void handleAskDoubt(tutorInput, true)} className="neha-3d-btn-cyan inline-flex h-[42px] items-center gap-1 rounded-xl px-4 text-xs font-bold">
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </div>
              </section>
            ) : null}

            {/* Transcript + Summary + Definitions + Quiz */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="neha-3d-card space-y-2 rounded-2xl p-4">
                <h3 className="text-sm font-bold text-cyan-200">Scene Narration Transcript</h3>
                <p className="text-xs leading-relaxed text-slate-200">{currentScene.narration}</p>
                {activeLesson.summary ? (
                  <div className="border-t border-sky-400/20 pt-2">
                    <h4 className="text-xs font-bold text-fuchsia-300">Lesson Summary</h4>
                    <p className="mt-1 text-xs text-slate-300">{activeLesson.summary}</p>
                  </div>
                ) : null}
              </section>

              <section className="neha-3d-card space-y-2 rounded-2xl p-4">
                <h3 className="text-sm font-bold text-cyan-200">Key Points &amp; Definitions</h3>
                <ul className="list-disc space-y-1 pl-4 text-xs text-slate-200">
                  {activeLesson.keyPoints.map((kp, i) => <li key={i}>{kp}</li>)}
                </ul>
                {activeLesson.definitions.length > 0 ? (
                  <div className="space-y-1 border-t border-sky-400/20 pt-2 text-xs">
                    {activeLesson.definitions.map((d, i) => (
                      <p key={i}><strong className="text-fuchsia-200">{d.term}:</strong> <span className="text-slate-300">{d.meaning}</span></p>
                    ))}
                  </div>
                ) : null}
              </section>
            </div>

            {activeLesson.quiz.length > 0 ? (
              <section className="neha-3d-card space-y-3 rounded-2xl p-5">
                <h3 className="text-sm font-bold text-cyan-200">Check Your Understanding (Quiz)</h3>
                <div className="space-y-4">
                  {activeLesson.quiz.map((q, qi) => {
                    const picked = quizAnswers[qi];
                    return (
                      <div key={qi} className="space-y-2 rounded-xl border border-sky-400/20 bg-slate-900/45 p-3">
                        <p className="text-xs font-bold text-white">{qi + 1}. {q.question}</p>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {q.options.map((opt, oi) => {
                            const isPicked = picked === oi;
                            const isCorrect = oi === q.correctIndex;
                            const cls =
                              picked === undefined
                                ? 'neha-3d-btn text-slate-200'
                                : isCorrect
                                ? 'border border-emerald-400 bg-emerald-950/60 text-emerald-100'
                                : isPicked
                                ? 'border border-rose-400 bg-rose-950/60 text-rose-100'
                                : 'neha-3d-btn opacity-55';
                            return (
                              <button
                                key={oi}
                                type="button"
                                onClick={() => setQuizAnswers((prev) => ({ ...prev, [qi]: oi }))}
                                className={`min-h-[38px] rounded-xl px-3 py-1.5 text-left text-xs font-medium ${cls}`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                        {picked !== undefined ? <p className="text-[11px] text-cyan-200">{q.explanation}</p> : null}
                      </div>
                    );
                  })}
                </div>
                {activeLesson.followUpTopics.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    <span className="text-[11px] text-slate-400">Next topics:</span>
                    {activeLesson.followUpTopics.map((ft) => (
                      <button key={ft} type="button" onClick={() => { setTopicInput(ft); void handleGenerateOutline(ft); }} className="neha-3d-btn rounded-full px-3 py-1 text-[11px] font-semibold text-cyan-200">
                        {ft}
                      </button>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}
          </div>
        ) : null}
      </main>
    </div>
  );
}
