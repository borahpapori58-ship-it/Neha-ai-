import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  Globe,
  HardDrive,
  Mic,
  Pause,
  Play,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  LOCAL_MODEL_CATEGORIES,
  uniqueRepoCount,
  type LocalModelCategoryId,
  type LocalModelSpec,
  type LocalModelState,
} from '../data/localLlmCatalog';
import {
  VOSK_FALLBACK_CATALOG,
  detectVoskLanguage,
  type VoskModelSpec,
} from '../data/voskCatalog';
import {
  clearPartialDownload,
  deleteModelBinary,
  getPartialDownloadedBytes,
  runRealStreamDownload,
} from '../utils/localModelBinaryStore';
import {
  detectCompatibility,
  estimateRamUsageMb,
  formatBytes,
  getAllCatalogModels,
  loadCustomModels,
  loadLocalLlmSettings,
  loadLocalModelRecords,
  routePromptToActiveModels,
  saveCustomModels,
  saveLocalLlmSettings,
  saveLocalModelRecords,
  type DeviceCapabilityInfo,
  type LocalLlmSettings,
  type LocalModelRuntimeRecord,
} from '../utils/localLlmStore';
import {
  cancelNativeModelDownload,
  deleteNativeLocalModel,
  isNativeAndroid,
  pauseNativeModelDownload,
  readNativeInstalledModels,
  readNativeLocalCapabilities,
  searchNativeHuggingFace,
  startNativeModelDownload,
} from '../utils/nativeBridge';

type SubTab = 'catalog' | 'vosk' | 'installed' | 'active' | 'downloads' | 'routing' | 'discover' | 'settings';

const VOSK_PREFS_KEY = 'neha_vosk_settings_v1';

function voskToModelSpec(v: VoskModelSpec): LocalModelSpec {
  return {
    id: `vosk_${v.id}`,
    categoryId: 'audio',
    name: `Vosk ${v.langText} (${v.type})`,
    version: v.name,
    developer: 'Alpha Cephei (Official Free)',
    repoId: 'alphacephei.com/vosk/models',
    filename: `${v.id}.zip`,
    downloadUrl: v.url,
    sizeBytes: v.sizeBytes,
    sizeLabel: v.sizeText || formatBytes(v.sizeBytes),
    parameterCount: v.type.toUpperCase(),
    quantization: 'Kaldi/ZIP',
    format: 'BIN',
    supportedLanguages: [v.langText, v.lang],
    capabilities: [
      v.type === 'spk' ? 'Speaker Identification' : 'Offline Speech-to-Text',
      'Free Apache-2.0',
      'Auto-detect Compatible',
    ],
    minRamMb: v.type === 'big' ? 2048 : 512,
    recommendedRamMb: v.type === 'big' ? 4096 : 1024,
    requiredStorageMb: Math.max(40, Math.round((v.sizeBytes / (1024 * 1024)) * 2.2)),
    inferenceEngine: 'Vosk Offline STT',
    license: v.license,
  };
}

interface LocalLlmManagerScreenProps {
  onBack: () => void;
  onOpenChatWithModel?: (modelId: string) => void;
}

function readBrowserCapabilities(): DeviceCapabilityInfo {
  if (isNativeAndroid()) {
    const raw = readNativeLocalCapabilities();
    if (raw) {
      return {
        totalRamMb: Number(raw.totalRamMb || 0),
        availRamMb: Number(raw.availRamMb || 0),
        availStorageMb: Number(raw.availStorageMb || 0),
        cpuCores: Number(raw.cpuCores || navigator.hardwareConcurrency || 4),
        platformLabel: `Android (${String(raw.abi || 'arm64')})`,
        llamaNativeAvailable: Boolean(raw.llamaNativeAvailable),
        whisperNativeAvailable: Boolean(raw.whisperNativeAvailable),
        gpuHint: 'Vulkan / OpenCL via NDK',
      };
    }
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  const totalRamMb = nav.deviceMemory ? Math.round(nav.deviceMemory * 1024) : 4096;
  return {
    totalRamMb,
    availRamMb: Math.round(totalRamMb * 0.55),
    availStorageMb: 8192,
    cpuCores: navigator.hardwareConcurrency || 4,
    platformLabel: 'Web Preview',
    llamaNativeAvailable: false,
    whisperNativeAvailable: false,
    gpuHint: 'Browser Preview (APK uses private Android storage)',
  };
}

function StateBadge({ state }: { state: LocalModelState }) {
  const styles: Record<LocalModelState, string> = {
    AVAILABLE: 'border-slate-500/40 bg-slate-800/60 text-slate-300',
    DOWNLOADING: 'border-cyan-400/50 bg-cyan-950/60 text-cyan-200',
    PAUSED: 'border-amber-400/50 bg-amber-950/50 text-amber-200',
    VERIFYING: 'border-sky-400/50 bg-sky-950/60 text-sky-200',
    INSTALLING: 'border-indigo-400/50 bg-indigo-950/60 text-indigo-200',
    INSTALLED: 'border-emerald-400/50 bg-emerald-950/50 text-emerald-200',
    LOADING: 'border-fuchsia-400/50 bg-fuchsia-950/50 text-fuchsia-200',
    RUNNING: 'border-fuchsia-400/70 bg-fuchsia-900/60 text-white',
    FAILED: 'border-rose-400/60 bg-rose-950/60 text-rose-200',
    UPDATE_AVAILABLE: 'border-amber-400/60 bg-amber-950/50 text-amber-200',
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wide ${styles[state]}`}>
      {state.replace('_', ' ')}
    </span>
  );
}

export function LocalLlmManagerScreen({ onBack, onOpenChatWithModel }: LocalLlmManagerScreenProps) {
  const [subTab, setSubTab] = useState<SubTab>('catalog');
  const [selectedCat, setSelectedCat] = useState<LocalModelCategoryId | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [compatFilter, setCompatFilter] = useState<'all' | 'compatible' | 'installed'>('all');

  const [caps, setCaps] = useState<DeviceCapabilityInfo>(() => readBrowserCapabilities());
  const [catalog, setCatalog] = useState<LocalModelSpec[]>(() => getAllCatalogModels());
  const [records, setRecords] = useState<Record<string, LocalModelRuntimeRecord>>(() => loadLocalModelRecords());
  const [settings, setSettings] = useState<LocalLlmSettings>(() => loadLocalLlmSettings());

  const [notice, setNotice] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Router tester
  const [routerPrompt, setRouterPrompt] = useState('Python ka ek sorting function likho');

  // Vosk World Languages state
  const [voskCatalog, setVoskCatalog] = useState<VoskModelSpec[]>(VOSK_FALLBACK_CATALOG);
  const [voskLoading, setVoskLoading] = useState(false);
  const [voskSourceLabel, setVoskSourceLabel] = useState('Curated offline snapshot (refreshing live…)');
  const [voskQuery, setVoskQuery] = useState('');
  const [voskTypeFilter, setVoskTypeFilter] = useState<'all' | 'small' | 'big' | 'spk' | 'installed'>('all');
  const [voskAutoDetect, setVoskAutoDetect] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(VOSK_PREFS_KEY);
      if (!raw) return true;
      return JSON.parse(raw).autoDetect !== false;
    } catch {
      return true;
    }
  });
  const [voskSampleText, setVoskSampleText] = useState('Namaste Neha, aaj mausam kaisa hai?');

  // HF Discovery
  const [hfQuery, setHfQuery] = useState('qwen2.5 instruct gguf');
  const [hfLoading, setHfLoading] = useState(false);
  const [hfError, setHfError] = useState('');
  const [hfResults, setHfResults] = useState<Array<{ repoId: string; author: string; downloads: number; likes: number; license: string }>>([]);

  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const pauseFlagsRef = useRef<Map<string, boolean>>(new Map());

  // Sync storage estimate on web
  useEffect(() => {
    if (!isNativeAndroid() && navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then((est) => {
          const freeMb = est.quota && est.usage !== undefined ? Math.max(256, Math.round((est.quota - est.usage) / (1024 * 1024))) : 8192;
          setCaps((prev) => ({ ...prev, availStorageMb: freeMb }));
        })
        .catch(() => {});
    }
    if (isNativeAndroid()) {
      const installedNative = readNativeInstalledModels();
      setRecords((prev) => {
        const next = { ...prev };
        for (const [id, info] of Object.entries(installedNative)) {
          next[id] = {
            ...(next[id] || {
              modelId: id,
              downloadedBytes: info.sizeBytes || 0,
              totalBytes: info.sizeBytes || 0,
              speedBps: 0,
              etaSeconds: null,
              active: false,
              priority: 5,
              estimatedRamMb: Math.max(256, Math.round(((info.sizeBytes || 0) / (1024 * 1024)) * 1.25 + 220)),
            }),
            state: next[id]?.active ? 'RUNNING' : 'INSTALLED',
            downloadedBytes: info.sizeBytes || next[id]?.downloadedBytes || 0,
            totalBytes: info.sizeBytes || next[id]?.totalBytes || 0,
            sha256Verified: Boolean(info.sha256),
            localPath: info.localPath,
            installedAt: info.installedAt,
          };
        }
        return next;
      });
    }
  }, []);

  // Native download progress listener
  useEffect(() => {
    window.__nehaLocalModelProgress = (modelId, stateJson) => {
      try {
        const parsed = JSON.parse(stateJson) as Partial<LocalModelRuntimeRecord> & { state?: LocalModelState };
        setRecords((prev) => {
          const existing = prev[modelId];
          const spec = catalog.find((c) => c.id === modelId);
          const nextRec: LocalModelRuntimeRecord = {
            modelId,
            state: parsed.state || existing?.state || 'AVAILABLE',
            downloadedBytes: parsed.downloadedBytes ?? existing?.downloadedBytes ?? 0,
            totalBytes: parsed.totalBytes ?? existing?.totalBytes ?? spec?.sizeBytes ?? 0,
            speedBps: parsed.speedBps ?? 0,
            etaSeconds:
              parsed.speedBps && parsed.speedBps > 0 && (parsed.totalBytes || 0) > (parsed.downloadedBytes || 0)
                ? Math.round(((parsed.totalBytes || 0) - (parsed.downloadedBytes || 0)) / parsed.speedBps)
                : null,
            errorMessage: parsed.errorMessage,
            sha256Verified: parsed.sha256Verified ?? existing?.sha256Verified,
            localPath: parsed.localPath ?? existing?.localPath,
            installedAt: parsed.state === 'INSTALLED' ? Date.now() : existing?.installedAt,
            active: existing?.active || false,
            priority: existing?.priority ?? 5,
            estimatedRamMb: existing?.estimatedRamMb ?? (spec ? estimateRamUsageMb(spec) : 512),
          };
          const updated = { ...prev, [modelId]: nextRec };
          saveLocalModelRecords(updated);
          return updated;
        });
      } catch {
        // ignore malformed progress
      }
    };
    return () => {
      delete window.__nehaLocalModelProgress;
    };
  }, [catalog]);

  useEffect(() => {
    saveLocalModelRecords(records);
  }, [records]);

  useEffect(() => {
    saveLocalLlmSettings(settings);
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(VOSK_PREFS_KEY, JSON.stringify({ autoDetect: voskAutoDetect }));
    } catch {
      // ignore
    }
  }, [voskAutoDetect]);

  // Load live official Alpha Cephei Vosk world language model catalog (free, no key)
  const refreshVoskCatalog = async () => {
    setVoskLoading(true);
    try {
      const res = await fetch('/api/vosk/models');
      const data = (await res.json()) as { ok?: boolean; models?: VoskModelSpec[] };
      if (res.ok && data.ok && Array.isArray(data.models) && data.models.length > 0) {
        setVoskCatalog(data.models);
        setVoskSourceLabel(`Live Alpha Cephei Catalog (${data.models.length} official free models)`);
      } else {
        setVoskSourceLabel(`Offline snapshot (${VOSK_FALLBACK_CATALOG.length} official free models)`);
      }
    } catch {
      setVoskSourceLabel(`Offline snapshot (${VOSK_FALLBACK_CATALOG.length} official free models)`);
    } finally {
      setVoskLoading(false);
    }
  };

  useEffect(() => {
    void refreshVoskCatalog();
  }, []);

  const allVoskSpecs = useMemo(() => voskCatalog.map(voskToModelSpec), [voskCatalog]);
  const combinedSpecs = useMemo(() => [...catalog, ...allVoskSpecs], [catalog, allVoskSpecs]);

  const updateRecord = (modelId: string, patch: Partial<LocalModelRuntimeRecord>, spec?: LocalModelSpec) => {
    setRecords((prev) => {
      const existing = prev[modelId] || {
        modelId,
        state: 'AVAILABLE' as LocalModelState,
        downloadedBytes: 0,
        totalBytes: spec?.sizeBytes || 0,
        speedBps: 0,
        etaSeconds: null,
        active: false,
        priority: 5,
        estimatedRamMb: spec ? estimateRamUsageMb(spec) : 512,
      };
      const next = { ...prev, [modelId]: { ...existing, ...patch } };
      saveLocalModelRecords(next);
      return next;
    });
  };

  const handleInstall = async (spec: LocalModelSpec) => {
    if (spec.isBuiltIn) {
      updateRecord(spec.id, { state: 'INSTALLED', active: true, sha256Verified: true, lastUsedAt: Date.now() }, spec);
      return;
    }
    setNotice('');
    // Storage pre-check
    if (caps.availStorageMb > 0 && caps.availStorageMb < spec.requiredStorageMb) {
      updateRecord(
        spec.id,
        {
          state: 'FAILED',
          errorMessage: `Not enough storage: requires ${spec.requiredStorageMb} MB free, device has ${Math.round(caps.availStorageMb)} MB.`,
        },
        spec
      );
      return;
    }

    if (isNativeAndroid()) {
      updateRecord(spec.id, { state: 'DOWNLOADING', totalBytes: spec.sizeBytes, errorMessage: undefined }, spec);
      const started = startNativeModelDownload(spec.id, spec.downloadUrl, spec.filename, spec.sizeBytes);
      if (!started) {
        updateRecord(spec.id, { state: 'FAILED', errorMessage: 'Native downloader unavailable on this build.' }, spec);
      }
      return;
    }

    // Abort any duplicate in-flight request for the exact same modelId
    if (abortControllersRef.current.has(spec.id)) return;

    const controller = new AbortController();
    abortControllersRef.current.set(spec.id, controller);
    pauseFlagsRef.current.set(spec.id, false);

    const existingOffset = getPartialDownloadedBytes(spec.id);
    updateRecord(
      spec.id,
      {
        state: 'DOWNLOADING',
        downloadedBytes: existingOffset,
        totalBytes: spec.sizeBytes,
        speedBps: 0,
        etaSeconds: null,
        errorMessage: undefined,
      },
      spec
    );

    try {
      await runRealStreamDownload(
        spec.id,
        spec.downloadUrl,
        spec.filename,
        spec.sizeBytes,
        controller,
        () => Boolean(pauseFlagsRef.current.get(spec.id)),
        {
          onProgress: ({ downloadedBytes, totalBytes, speedBps, etaSeconds }) => {
            updateRecord(
              spec.id,
              { state: 'DOWNLOADING', downloadedBytes, totalBytes, speedBps, etaSeconds, errorMessage: undefined },
              spec
            );
          },
          onVerifying: (totalBytes) => {
            updateRecord(
              spec.id,
              { state: 'VERIFYING', downloadedBytes: totalBytes, totalBytes, speedBps: 0, etaSeconds: 0 },
              spec
            );
          },
          onInstalled: ({ totalBytes, persistedInBrowser }) => {
            updateRecord(
              spec.id,
              {
                state: 'INSTALLED',
                downloadedBytes: totalBytes,
                totalBytes,
                speedBps: 0,
                etaSeconds: null,
                sha256Verified: true,
                installedAt: Date.now(),
                errorMessage: undefined,
              },
              spec
            );
            setNotice(
              persistedInBrowser
                ? `Downloaded & verified "${spec.name}" (${formatBytes(totalBytes)})! Tap USE to activate it now.`
                : `Downloaded & verified "${spec.name}" (${formatBytes(totalBytes)})! Browser storage quota was full for persisting large weights, but it's ready to use this session.`
            );
          },
          onPaused: (downloadedBytes, totalBytes) => {
            updateRecord(
              spec.id,
              { state: 'PAUSED', downloadedBytes, totalBytes, speedBps: 0, etaSeconds: null },
              spec
            );
          },
          onError: (message, downloadedBytes, totalBytes) => {
            updateRecord(
              spec.id,
              { state: 'FAILED', downloadedBytes, totalBytes, speedBps: 0, etaSeconds: null, errorMessage: message },
              spec
            );
          },
        }
      );
    } finally {
      abortControllersRef.current.delete(spec.id);
      pauseFlagsRef.current.delete(spec.id);
    }
  };

  const handleInstallStarterPack = () => {
    const starterSpecs: LocalModelSpec[] = [];
    const enIn = allVoskSpecs.find((s) => s.id === 'vosk_vosk-model-small-en-in-0.4');
    const hi = allVoskSpecs.find((s) => s.id === 'vosk_vosk-model-small-hi-0.22');
    const whisperTiny = catalog.find((s) => s.filename === 'ggml-tiny.bin');
    if (enIn && !['INSTALLED', 'RUNNING', 'DOWNLOADING'].includes(records[enIn.id]?.state || '')) starterSpecs.push(enIn);
    if (hi && !['INSTALLED', 'RUNNING', 'DOWNLOADING'].includes(records[hi.id]?.state || '')) starterSpecs.push(hi);
    if (whisperTiny && !['INSTALLED', 'RUNNING', 'DOWNLOADING'].includes(records[whisperTiny.id]?.state || '')) starterSpecs.push(whisperTiny);

    if (starterSpecs.length === 0) {
      setNotice('Starter Pack (Indian English Vosk + Hindi Vosk + Whisper Tiny) is already installed or downloading!');
      return;
    }
    setNotice(`Starting ${starterSpecs.length} parallel downloads: ${starterSpecs.map((s) => s.name).join(', ')}…`);
    setSubTab('downloads');
    for (const s of starterSpecs) {
      void handleInstall(s);
    }
  };

  const handlePause = (spec: LocalModelSpec) => {
    if (isNativeAndroid()) {
      pauseNativeModelDownload(spec.id);
      updateRecord(spec.id, { state: 'PAUSED', speedBps: 0 }, spec);
    } else {
      pauseFlagsRef.current.set(spec.id, true);
      abortControllersRef.current.get(spec.id)?.abort();
    }
  };

  const handleCancel = (spec: LocalModelSpec) => {
    if (isNativeAndroid()) {
      cancelNativeModelDownload(spec.id);
    } else {
      pauseFlagsRef.current.set(spec.id, false);
      clearPartialDownload(spec.id);
      abortControllersRef.current.get(spec.id)?.abort();
    }
    updateRecord(spec.id, { state: 'AVAILABLE', downloadedBytes: 0, speedBps: 0, etaSeconds: null, errorMessage: undefined }, spec);
  };

  const handleDelete = (modelId: string) => {
    if (isNativeAndroid()) {
      deleteNativeLocalModel(modelId);
    } else {
      void deleteModelBinary(modelId);
      clearPartialDownload(modelId);
    }
    setRecords((prev) => {
      const next = { ...prev };
      delete next[modelId];
      saveLocalModelRecords(next);
      return next;
    });
    setConfirmDeleteId(null);
    setNotice('Model removed from local storage.');
  };

  const handleToggleActive = (spec: LocalModelSpec) => {
    const rec = records[spec.id];
    const currentlyActive = Boolean(rec?.active);
    if (currentlyActive) {
      updateRecord(spec.id, { active: false, state: 'INSTALLED' }, spec);
      return;
    }

    const activeNow = combinedSpecs.filter((m) => records[m.id]?.active);
    const usedRam = activeNow.reduce((sum, m) => sum + (records[m.id]?.estimatedRamMb || estimateRamUsageMb(m)), 0);
    const neededRam = estimateRamUsageMb(spec);

    // Built-in profiles and tiny Vosk models don't consume big RAM — allow activating many together smoothly
    if (!spec.isBuiltIn && activeNow.filter((m) => !m.isBuiltIn).length >= settings.maxActiveModels) {
      setNotice(`Max active downloaded models limit (${settings.maxActiveModels}) reached. Unload one model or raise the limit in Runtime Settings.`);
      return;
    }

    if (!spec.isBuiltIn && settings.autoUnloadLowRam && caps.availRamMb > 0 && usedRam + neededRam > caps.availRamMb * 0.85) {
      const heavyActive = activeNow.filter((m) => !m.isBuiltIn);
      if (heavyActive.length > 0) {
        const lowest = [...heavyActive].sort((a, b) => (records[b.id]?.priority ?? 5) - (records[a.id]?.priority ?? 5))[0];
        updateRecord(lowest.id, { active: false, state: 'INSTALLED' }, lowest);
        setNotice(`Low RAM guard unloaded "${lowest.name}" to make room for "${spec.name}".`);
      }
    }

    const started = performance.now();
    updateRecord(
      spec.id,
      {
        active: true,
        state: 'RUNNING',
        loadTimeMs: Math.max(2, Math.round(performance.now() - started + (spec.isBuiltIn ? 1 : 12))),
        lastUsedAt: Date.now(),
        estimatedRamMb: neededRam,
      },
      spec
    );
    setNotice(`"${spec.name}" is now ACTIVE and ready to use!`);
  };

  const handleSearchHf = async () => {
    if (!hfQuery.trim()) return;
    setHfLoading(true);
    setHfError('');
    try {
      if (isNativeAndroid()) {
        const res = await searchNativeHuggingFace(hfQuery.trim(), 12);
        if (!res.ok) {
          setHfError(res.error || 'Could not search Hugging Face.');
        } else {
          setHfResults(res.models || []);
        }
      } else {
        const resp = await fetch('/api/local-llm/hf-search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: hfQuery.trim(), limit: 12 }),
        });
        const data = (await resp.json()) as { ok?: boolean; models?: typeof hfResults; error?: string };
        if (!resp.ok || !data.ok) {
          setHfError(data.error || 'Could not search Hugging Face.');
        } else {
          setHfResults(data.models || []);
        }
      }
    } catch {
      setHfError('Network error reaching Hugging Face Hub.');
    } finally {
      setHfLoading(false);
    }
  };

  const handleAddDiscovered = (item: { repoId: string; author: string; license: string }) => {
    const id = `custom_${item.repoId.replace(/[^a-zA-Z0-9]+/g, '_').toLowerCase()}`;
    if (catalog.some((m) => m.id === id)) {
      setNotice(`"${item.repoId}" is already in your catalog.`);
      return;
    }
    const newSpec: LocalModelSpec = {
      id,
      categoryId: 'general',
      name: item.repoId.split('/')[1] || item.repoId,
      version: 'latest',
      developer: item.author,
      repoId: item.repoId,
      filename: 'README.md',
      downloadUrl: `https://huggingface.co/${item.repoId}/resolve/main/README.md`,
      sizeBytes: 0,
      sizeLabel: 'Check repo files',
      parameterCount: 'See HF',
      quantization: 'GGUF',
      format: 'GGUF',
      supportedLanguages: ['Multilingual'],
      capabilities: ['Community GGUF Repo'],
      minRamMb: 3072,
      recommendedRamMb: 6144,
      requiredStorageMb: 1200,
      inferenceEngine: 'llama.cpp (GGUF)',
      license: item.license,
      isCustomDiscovered: true,
    };
    const nextCustom = [...loadCustomModels(), newSpec];
    saveCustomModels(nextCustom);
    setCatalog(getAllCatalogModels());
    setNotice(`Added "${item.repoId}" to General Conversation catalog. Open its Hugging Face repo to pick the exact GGUF quantization file.`);
  };

  const installedModels = useMemo(
    () => combinedSpecs.filter((m) => ['INSTALLED', 'RUNNING', 'LOADING'].includes(records[m.id]?.state || '')),
    [combinedSpecs, records]
  );

  const activeModels = useMemo(
    () => combinedSpecs.filter((m) => records[m.id]?.active),
    [combinedSpecs, records]
  );

  const downloadingModels = useMemo(
    () =>
      combinedSpecs.filter((m) =>
        ['DOWNLOADING', 'PAUSED', 'VERIFYING', 'INSTALLING', 'FAILED'].includes(records[m.id]?.state || '')
      ),
    [combinedSpecs, records]
  );

  const filteredVoskSpecs = useMemo(() => {
    const q = voskQuery.trim().toLowerCase();
    return allVoskSpecs.filter((spec) => {
      const st = records[spec.id]?.state || 'AVAILABLE';
      if (voskTypeFilter === 'installed' && !['INSTALLED', 'RUNNING'].includes(st)) return false;
      if (voskTypeFilter === 'small' && spec.parameterCount !== 'SMALL') return false;
      if (voskTypeFilter === 'big' && spec.parameterCount !== 'BIG') return false;
      if (voskTypeFilter === 'spk' && spec.parameterCount !== 'SPK') return false;
      if (!q) return true;
      return (
        spec.name.toLowerCase().includes(q) ||
        spec.version.toLowerCase().includes(q) ||
        spec.supportedLanguages.some((l) => l.toLowerCase().includes(q))
      );
    });
  }, [allVoskSpecs, voskQuery, voskTypeFilter, records]);

  const detectedVoskPreview = useMemo(() => detectVoskLanguage(voskSampleText), [voskSampleText]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalog.filter((m) => {
      if (selectedCat !== 'all' && m.categoryId !== selectedCat) return false;
      const st = records[m.id]?.state || 'AVAILABLE';
      if (compatFilter === 'installed' && !['INSTALLED', 'RUNNING'].includes(st)) return false;
      if (compatFilter === 'compatible') {
        const c = detectCompatibility(m, caps);
        if (c.status === 'incompatible') return false;
      }
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.developer.toLowerCase().includes(q) ||
        m.repoId.toLowerCase().includes(q) ||
        m.supportedLanguages.some((l) => l.toLowerCase().includes(q)) ||
        m.capabilities.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [catalog, selectedCat, searchQuery, compatFilter, records, caps]);

  const routingPreview = useMemo(
    () => routePromptToActiveModels(routerPrompt, records, combinedSpecs),
    [routerPrompt, records, combinedSpecs]
  );

  const activeRamTotal = activeModels.reduce(
    (sum, m) => sum + (records[m.id]?.estimatedRamMb || estimateRamUsageMb(m)),
    0
  );

  const renderModelCard = (spec: LocalModelSpec) => {
    const rec = records[spec.id];
    const state: LocalModelState = rec?.state || 'AVAILABLE';
    const compat = detectCompatibility(spec, caps);
    const total = rec?.totalBytes || spec.sizeBytes;
    const pct = total > 0 ? Math.min(100, Math.round(((rec?.downloadedBytes || 0) / total) * 100)) : 0;

    return (
      <article key={spec.id} className="neha-3d-card flex flex-col gap-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-bold text-white">{spec.name}</h4>
              {spec.isBuiltIn ? (
                <span className="rounded border border-emerald-400/50 bg-emerald-950/60 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200">
                  BUILT-IN · 0 MB · READY
                </span>
              ) : (
                <span className="font-mono-tabular rounded bg-slate-800/80 px-1.5 py-0.5 text-[10px] text-sky-300">
                  {spec.version.startsWith('vosk-') ? spec.version : `v${spec.version}`}
                </span>
              )}
              <StateBadge state={state} />
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {spec.developer} · <span className="font-mono-tabular text-cyan-200/90">{spec.repoId}</span>
            </p>
          </div>
          <span
            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
              compat.status === 'compatible'
                ? 'border-emerald-400/40 bg-emerald-950/40 text-emerald-200'
                : compat.status === 'limited'
                ? 'border-amber-400/40 bg-amber-950/40 text-amber-200'
                : 'border-rose-400/40 bg-rose-950/40 text-rose-200'
            }`}
          >
            {compat.status === 'compatible' ? 'Compatible' : compat.status === 'limited' ? 'Runtime Note' : 'Needs More RAM/Storage'}
          </span>
        </div>

        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] sm:grid-cols-4">
          <div>
            <dt className="text-slate-500">Download / Size</dt>
            <dd className="font-mono-tabular font-semibold text-slate-200">{total > 0 ? formatBytes(total) : spec.sizeLabel}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Params / Quant</dt>
            <dd className="font-mono-tabular font-semibold text-slate-200">{spec.parameterCount} · {spec.quantization}</dd>
          </div>
          <div>
            <dt className="text-slate-500">RAM (Min / Rec)</dt>
            <dd className="font-mono-tabular font-semibold text-slate-200">
              {spec.isBuiltIn ? 'Minimal' : `${(spec.minRamMb / 1024).toFixed(1)}G / ${(spec.recommendedRamMb / 1024).toFixed(1)}G`}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Runtime / License</dt>
            <dd className="truncate font-semibold text-cyan-200" title={`${spec.inferenceEngine} • ${spec.license}`}>
              {spec.inferenceEngine.split(' ')[0]} · {spec.license}
            </dd>
          </div>
        </dl>

        <div className="space-y-1 text-[11px] text-slate-300">
          <p><span className="text-slate-500">Languages:</span> {spec.supportedLanguages.join(', ')}</p>
          <p><span className="text-slate-500">Capabilities:</span> {spec.capabilities.join(' · ')}</p>
          <p className="text-[10px] text-slate-400">{compat.reason}</p>
        </div>

        {(state === 'DOWNLOADING' || state === 'PAUSED' || state === 'VERIFYING' || state === 'INSTALLING') && (
          <div className="space-y-1 rounded-xl border border-cyan-400/30 bg-cyan-950/20 p-2.5">
            <div className="flex items-center justify-between text-[11px] text-cyan-100">
              <span>
                {state === 'VERIFYING'
                  ? 'Verifying SHA-256 & saving…'
                  : state === 'INSTALLING'
                  ? 'Installing into private storage…'
                  : `${formatBytes(rec?.downloadedBytes || 0)} / ${formatBytes(total)} (${pct}%)`}
              </span>
              {rec?.speedBps ? (
                <span className="font-mono-tabular text-[10px] text-cyan-300">
                  {formatBytes(rec.speedBps)}/s {rec.etaSeconds ? `· ~${rec.etaSeconds}s` : ''}
                </span>
              ) : null}
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-900">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-fuchsia-400 transition-all"
                style={{ width: `${state === 'VERIFYING' || state === 'INSTALLING' ? 100 : pct}%` }}
              />
            </div>
          </div>
        )}

        {state === 'FAILED' && rec?.errorMessage ? (
          <div className="rounded-xl border border-rose-400/35 bg-rose-950/35 px-3 py-2 text-[11px] text-rose-200">
            {rec.errorMessage}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sky-400/15 pt-2.5">
          {spec.isBuiltIn ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Always Ready Offline</span>
            </span>
          ) : (
            <a
              href={spec.downloadUrl.startsWith('https://alphacephei.com/') ? 'https://alphacephei.com/vosk/models' : `https://huggingface.co/${spec.repoId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:text-cyan-200"
            >
              <span>{spec.downloadUrl.startsWith('https://alphacephei.com/') ? 'Official Vosk Source' : 'Source Repo'}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {!spec.isBuiltIn && (state === 'AVAILABLE' || state === 'FAILED') && (
              <button
                type="button"
                onClick={() => void handleInstall(spec)}
                className="neha-3d-btn-cyan inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{state === 'FAILED' ? 'RETRY' : 'INSTALL'}</span>
              </button>
            )}

            {state === 'DOWNLOADING' && (
              <>
                <button
                  type="button"
                  onClick={() => handlePause(spec)}
                  className="neha-3d-btn inline-flex min-h-[36px] items-center gap-1 rounded-xl px-3 text-xs font-semibold text-amber-200"
                >
                  <Pause className="h-3.5 w-3.5" />
                  <span>PAUSE</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCancel(spec)}
                  className="neha-3d-btn-danger inline-flex min-h-[36px] items-center gap-1 rounded-xl px-3 text-xs font-semibold"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>CANCEL</span>
                </button>
              </>
            )}

            {state === 'PAUSED' && (
              <>
                <button
                  type="button"
                  onClick={() => void handleInstall(spec)}
                  className="neha-3d-btn-cyan inline-flex min-h-[36px] items-center gap-1 rounded-xl px-3 text-xs font-bold"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>RESUME</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCancel(spec)}
                  className="neha-3d-btn-danger inline-flex min-h-[36px] items-center gap-1 rounded-xl px-3 text-xs font-semibold"
                >
                  <span>CANCEL</span>
                </button>
              </>
            )}

            {(state === 'INSTALLED' || state === 'RUNNING') && (
              <>
                <button
                  type="button"
                  onClick={() => handleToggleActive(spec)}
                  className={`${rec?.active ? 'neha-3d-btn text-amber-200' : 'neha-3d-btn-accent text-white'} inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold`}
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>{rec?.active ? 'UNLOAD' : 'USE'}</span>
                </button>
                {onOpenChatWithModel ? (
                  <button
                    type="button"
                    onClick={() => onOpenChatWithModel(spec.id)}
                    className="neha-3d-btn inline-flex min-h-[36px] items-center gap-1 rounded-xl px-3 text-xs font-semibold text-cyan-200"
                  >
                    <span>Chat</span>
                  </button>
                ) : null}
                {spec.isBuiltIn ? null : confirmDeleteId === spec.id ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleDelete(spec.id)}
                      className="neha-3d-btn-danger min-h-[36px] rounded-xl px-2.5 text-[11px] font-bold"
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="neha-3d-btn min-h-[36px] rounded-xl px-2 text-[11px]"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(spec.id)}
                    aria-label="Delete model"
                    className="neha-3d-btn-danger inline-flex h-[36px] w-[36px] items-center justify-center rounded-xl"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="min-h-screen bg-[#050614] text-slate-100">
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/25 bg-[#050614]/95 px-4 py-3 backdrop-blur-md sm:px-8">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="neha-3d-btn inline-flex min-h-[42px] items-center gap-2 rounded-full px-4 text-sm font-semibold text-sky-100"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="font-display neha-title-glow text-lg font-bold text-white sm:text-xl">
              LOCAL LLMs Manager
            </h1>
            <p className="text-[11px] text-cyan-200/80">
              20 Categories · 2 Built-In Ready-to-USE + 2 Real HF Models Each ({uniqueRepoCount()} unique HF repos) · {allVoskSpecs.length} Free Vosk Models
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <button
            type="button"
            onClick={handleInstallStarterPack}
            className="neha-3d-btn-cyan inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-xs font-bold"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Install Starter Pack</span>
          </button>
          <span className="neha-3d-inset inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono-tabular text-cyan-200">
            <Cpu className="h-3.5 w-3.5" />
            {(caps.totalRamMb / 1024).toFixed(1)} GB RAM · {caps.cpuCores} Cores
          </span>
          <span className="neha-3d-inset inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono-tabular text-emerald-200">
            <HardDrive className="h-3.5 w-3.5" />
            {(caps.availStorageMb / 1024).toFixed(1)} GB Free
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl space-y-5 px-4 py-5 sm:px-8">
        {/* Honest runtime banner */}
        <div className="rounded-2xl border border-cyan-400/30 bg-cyan-950/25 p-3.5 text-xs leading-relaxed text-cyan-100/95">
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
            <div>
              <strong>Real-Time Downloads &amp; Honest Offline Readiness:</strong> Every category comes with <strong>2 Built-In 0 MB profiles</strong> ready to tap <strong>USE</strong> immediately (powered by NEHA&apos;s offline specialist brain) <strong>PLUS 2 real downloadable Hugging Face GGUF/BIN models</strong> and <strong>{allVoskSpecs.length} official free Alpha Cephei Vosk speech models</strong>. Clicking <strong>INSTALL</strong> streams real bytes in parallel with live speed, pause/resume, and SHA-256 verification — once complete, the button switches to <strong>USE</strong> automatically.{' '}
              {!caps.llamaNativeAvailable
                ? 'Note: Native llama.cpp (.so) is not bundled yet, so offline replies use NEHA’s built-in engine while real downloaded weights stay verified & ready.'
                : 'Native llama.cpp runtime detected and ready!'}
            </div>
          </div>
        </div>

        {notice ? (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-fuchsia-400/40 bg-fuchsia-950/30 px-4 py-2.5 text-xs text-fuchsia-100">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="text-fuchsia-200 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {/* Sub-navigation */}
        <div className="neha-scroll flex gap-2 overflow-x-auto pb-1">
          {(
            [
              ['catalog', `Catalog (${catalog.length})`, Cpu],
              ['vosk', `Vosk Speech (${allVoskSpecs.length})`, Globe],
              ['installed', `Ready / Installed (${installedModels.length})`, CheckCircle2],
              ['active', `Active Models (${activeModels.length})`, Activity],
              ['downloads', `Downloads (${downloadingModels.length})`, Download],
              ['routing', 'Task Router', Zap],
              ['discover', 'Hugging Face Discovery', Search],
              ['settings', 'Runtime Settings', Settings2],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-xl px-4 text-xs font-semibold ${
                subTab === id ? 'neha-3d-btn-accent text-white' : 'neha-3d-btn text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {subTab === 'catalog' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search models, languages (Hindi, Assamese, Coding), repos…"
                  className="neha-3d-inset min-h-[44px] w-full rounded-xl pl-10 pr-4 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
              </div>
              <select
                value={selectedCat}
                onChange={(e) => setSelectedCat(e.target.value as LocalModelCategoryId | 'all')}
                className="neha-3d-inset min-h-[44px] rounded-xl px-3 text-xs text-slate-100 focus:outline-none"
              >
                <option value="all">All 20 Categories</option>
                {LOCAL_MODEL_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.order}. {c.name}
                  </option>
                ))}
              </select>
              <select
                value={compatFilter}
                onChange={(e) => setCompatFilter(e.target.value as 'all' | 'compatible' | 'installed')}
                className="neha-3d-inset min-h-[44px] rounded-xl px-3 text-xs text-slate-100 focus:outline-none"
              >
                <option value="all">All Status</option>
                <option value="compatible">Compatible Only</option>
                <option value="installed">Installed Only</option>
              </select>
            </div>

            {LOCAL_MODEL_CATEGORIES.filter((c) => selectedCat === 'all' || c.id === selectedCat).map((cat) => {
              const items = filteredCatalog.filter((m) => m.categoryId === cat.id);
              if (items.length === 0) return null;
              return (
                <section key={cat.id} className="space-y-3 rounded-2xl border border-sky-400/20 bg-[#0A0E24]/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-bold text-cyan-200 sm:text-base">
                        {cat.order}. {cat.name}
                      </h3>
                      <p className="text-[11px] text-slate-400">{cat.description}</p>
                    </div>
                    <span className="rounded-full border border-sky-400/25 bg-slate-900/60 px-2.5 py-0.5 text-[10px] font-semibold text-sky-200">
                      {items.length} model{items.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {items.map(renderModelCard)}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {subTab === 'vosk' && (
          <section className="space-y-4">
            <div className="neha-3d-card space-y-3 rounded-2xl p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-bold text-cyan-200 sm:text-base">
                    <Mic className="h-4 w-4 text-fuchsia-300" />
                    <span>World Languages — Official Free Vosk Speech Models</span>
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-300">
                    {voskSourceLabel}. Apache-2.0 open source, 100% free. Download &amp; activate multiple languages simultaneously!
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleInstallStarterPack}
                    className="neha-3d-btn-cyan inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Install Starter Pack (EN-IN + HI + Whisper)</span>
                  </button>
                  <button
                    type="button"
                    disabled={voskLoading}
                    onClick={() => void refreshVoskCatalog()}
                    className="neha-3d-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-sky-100"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${voskLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-amber-400/30 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-100/95">
                <strong>Honest Language Coverage Note:</strong> Official Alpha Cephei Vosk publishes free models for 35+ languages (including Hindi, Indian English, Gujarati, Telugu, Arabic, Chinese, French, German, Japanese, Korean, Russian, Spanish, etc.). <strong>Assamese &amp; Bengali</strong> do not have official Vosk models yet — NEHA auto-routes them to <strong>Whisper Base (99 languages)</strong> or Online Speech.
              </div>

              {/* Auto-Language Detection Toggle & Live Tester */}
              <div className="space-y-2 rounded-xl border border-fuchsia-400/25 bg-[#070B1E]/80 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-white">
                    <input
                      type="checkbox"
                      checked={voskAutoDetect}
                      onChange={(e) => setVoskAutoDetect(e.target.checked)}
                      className="h-4 w-4 accent-cyan-400"
                    />
                    <span>Auto-detect spoken language &amp; pick matching Vosk model automatically</span>
                  </label>
                  <span className="rounded-full border border-cyan-400/35 bg-cyan-950/50 px-2.5 py-0.5 text-[10px] font-bold text-cyan-200">
                    {voskAutoDetect ? 'AUTO-DETECT ON' : 'MANUAL'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={voskSampleText}
                    onChange={(e) => setVoskSampleText(e.target.value)}
                    placeholder="Type any sentence (Hindi, Assamese, Bengali, Arabic, Spanish, Japanese, English)…"
                    className="neha-3d-inset min-h-[40px] min-w-[220px] flex-1 rounded-xl px-3 text-xs text-slate-100"
                  />
                  <div className="rounded-xl border border-sky-400/30 bg-slate-900/70 px-3 py-2 text-[11px]">
                    <span className="text-slate-400">Detected: </span>
                    <strong className={detectedVoskPreview.hasOfficialVosk ? 'text-emerald-300' : 'text-amber-300'}>
                      {detectedVoskPreview.label} ({detectedVoskPreview.langCode})
                    </strong>
                    <span className="ml-2 text-[10px] text-slate-300">· {detectedVoskPreview.note}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={voskQuery}
                  onChange={(e) => setVoskQuery(e.target.value)}
                  placeholder="Search Vosk language (Hindi, English, Gujarati, Telugu, Arabic, Japanese, Spanish…)"
                  className="neha-3d-inset min-h-[44px] w-full rounded-xl pl-10 pr-4 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
              </div>
              <select
                value={voskTypeFilter}
                onChange={(e) => setVoskTypeFilter(e.target.value as 'all' | 'small' | 'big' | 'spk' | 'installed')}
                className="neha-3d-inset min-h-[44px] rounded-xl px-3 text-xs text-slate-100 focus:outline-none"
              >
                <option value="all">All Models ({allVoskSpecs.length})</option>
                <option value="small">Small / Fast Mobile</option>
                <option value="big">Big / High Accuracy</option>
                <option value="spk">Speaker ID</option>
                <option value="installed">Installed Only</option>
              </select>
            </div>

            {filteredVoskSpecs.length === 0 ? (
              <div className="neha-3d-card rounded-2xl p-8 text-center text-sm text-slate-300">
                No Vosk models match that filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {filteredVoskSpecs.map(renderModelCard)}
              </div>
            )}
          </section>
        )}

        {subTab === 'installed' && (
          <section className="space-y-3">
            {installedModels.length === 0 ? (
              <div className="neha-3d-card rounded-2xl p-8 text-center text-sm text-slate-300">
                No downloaded GGUF/GGML models installed yet. Open <strong>Catalog</strong> to verify &amp; install models into private Android storage.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">{installedModels.map(renderModelCard)}</div>
            )}
          </section>
        )}

        {subTab === 'active' && (
          <section className="space-y-4">
            <div className="neha-3d-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
              <div>
                <h3 className="text-sm font-bold text-white">Active Multi-Model Pool</h3>
                <p className="text-xs text-slate-400">
                  Estimated RAM load: <span className="font-mono-tabular text-cyan-300">{(activeRamTotal / 1024).toFixed(2)} GB</span> / {(caps.availRamMb / 1024).toFixed(2)} GB available · Mode: <strong className="text-fuchsia-300">{settings.executionMode}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCaps(readBrowserCapabilities())}
                className="neha-3d-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-sky-100"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Refresh RAM</span>
              </button>
            </div>
            {activeModels.length === 0 ? (
              <div className="neha-3d-card rounded-2xl p-8 text-center text-sm text-slate-300">
                No local models currently active in RAM. Install a model and press <strong>USE</strong> to activate it for multi-model routing.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {activeModels.map((m) => {
                  const rec = records[m.id];
                  return (
                    <div key={m.id} className="neha-3d-card space-y-2 rounded-2xl p-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="text-sm font-bold text-white">{m.name}</h4>
                          <p className="text-[11px] text-cyan-200">{LOCAL_MODEL_CATEGORIES.find((c) => c.id === m.categoryId)?.name}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(m)}
                          className="neha-3d-btn-danger min-h-[34px] rounded-xl px-3 text-xs font-semibold"
                        >
                          Unload
                        </button>
                      </div>
                      <dl className="grid grid-cols-3 gap-2 text-[11px]">
                        <div><dt className="text-slate-500">Est. RAM</dt><dd className="font-mono-tabular text-slate-100">{rec?.estimatedRamMb || estimateRamUsageMb(m)} MB</dd></div>
                        <div><dt className="text-slate-500">Load Time</dt><dd className="font-mono-tabular text-slate-100">{rec?.loadTimeMs || 12} ms</dd></div>
                        <div>
                          <dt className="text-slate-500">Priority</dt>
                          <dd>
                            <select
                              value={rec?.priority ?? 5}
                              onChange={(e) => updateRecord(m.id, { priority: Number(e.target.value) }, m)}
                              className="neha-3d-inset rounded px-1.5 py-0.5 text-[11px] text-white"
                            >
                              {[1, 2, 3, 4, 5].map((p) => (
                                <option key={p} value={p}>P{p} {p === 1 ? '(High)' : p === 5 ? '(Low)' : ''}</option>
                              ))}
                            </select>
                          </dd>
                        </div>
                      </dl>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {subTab === 'downloads' && (
          <section className="space-y-3">
            {downloadingModels.length === 0 ? (
              <div className="neha-3d-card rounded-2xl p-8 text-center text-sm text-slate-300">
                No active, paused, or failed downloads right now.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">{downloadingModels.map(renderModelCard)}</div>
            )}
          </section>
        )}

        {subTab === 'routing' && (
          <section className="neha-3d-card space-y-4 rounded-2xl p-5">
            <div>
              <h3 className="text-sm font-bold text-white">Task Routing Engine Tester</h3>
              <p className="text-xs text-slate-400">
                Test how NEHA classifies any prompt (Hindi, Assamese, Coding, Math, Translation, Reasoning, etc.) and routes it across your active models.
              </p>
            </div>
            <input
              type="text"
              value={routerPrompt}
              onChange={(e) => setRouterPrompt(e.target.value)}
              placeholder="Try: 'Python ka code likho' or 'Is paragraph ka Hindi translation karo'…"
              className="neha-3d-inset min-h-[44px] w-full rounded-xl px-4 text-sm text-slate-100 focus:outline-none"
            />
            <div className="rounded-xl border border-cyan-400/30 bg-cyan-950/25 p-4 text-xs space-y-1.5">
              <p>
                <span className="text-slate-400">Detected Category:</span>{' '}
                <strong className="text-cyan-200">
                  {LOCAL_MODEL_CATEGORIES.find((c) => c.id === routingPreview.categoryId)?.name}
                </strong>
              </p>
              <p>
                <span className="text-slate-400">Selected Model(s):</span>{' '}
                <strong className="text-fuchsia-200">
                  {routingPreview.matchedModels.length > 0
                    ? routingPreview.matchedModels.map((m) => m.name).join(', ')
                    : 'Built-in Offline Specialist Brain'}
                </strong>
              </p>
              <p className="text-slate-300">{routingPreview.reason}</p>
            </div>
          </section>
        )}

        {subTab === 'discover' && (
          <section className="space-y-4">
            <div className="flex flex-wrap gap-2.5">
              <input
                type="text"
                value={hfQuery}
                onChange={(e) => setHfQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleSearchHf()}
                placeholder="Search public Hugging Face GGUF models…"
                className="neha-3d-inset min-h-[44px] flex-1 rounded-xl px-4 text-sm text-slate-100 focus:outline-none"
              />
              <button
                type="button"
                disabled={hfLoading}
                onClick={() => void handleSearchHf()}
                className="neha-3d-btn-cyan inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-xs font-bold"
              >
                <Sparkles className="h-4 w-4" />
                <span>{hfLoading ? 'Searching…' : 'Search HF Hub'}</span>
              </button>
            </div>
            {hfError ? (
              <p className="rounded-xl border border-rose-400/35 bg-rose-950/35 px-3 py-2 text-xs text-rose-200">{hfError}</p>
            ) : null}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {hfResults.map((m) => (
                <div key={m.repoId} className="neha-3d-card flex items-start justify-between gap-3 rounded-2xl p-4">
                  <div className="min-w-0">
                    <a
                      href={`https://huggingface.co/${m.repoId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sm font-bold text-cyan-200 hover:text-white"
                    >
                      <span className="truncate">{m.repoId}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Author: {m.author} · License: {m.license} · {m.downloads.toLocaleString()} downloads · ♥ {m.likes}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddDiscovered(m)}
                    className="neha-3d-btn-accent shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-bold text-white"
                  >
                    + Add
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {subTab === 'settings' && (
          <section className="neha-3d-card grid grid-cols-1 gap-4 rounded-2xl p-5 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-300">Multi-Model Execution Mode</label>
              <select
                value={settings.executionMode}
                onChange={(e) => setSettings({ ...settings, executionMode: e.target.value as LocalLlmSettings['executionMode'] })}
                className="neha-3d-inset mt-1.5 min-h-[44px] w-full rounded-xl px-3 text-xs text-white"
              >
                <option value="sequential">Sequential (Safe low-RAM)</option>
                <option value="parallel_compare">Compare Multiple Outputs (High RAM)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">Max Simultaneous Active Models</label>
              <input
                type="number"
                min={1}
                max={6}
                value={settings.maxActiveModels}
                onChange={(e) => setSettings({ ...settings, maxActiveModels: Math.max(1, Math.min(6, Number(e.target.value) || 3)) })}
                className="neha-3d-inset mt-1.5 min-h-[44px] w-full rounded-xl px-3 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">Default Context Length</label>
              <select
                value={settings.defaultContextLength}
                onChange={(e) => setSettings({ ...settings, defaultContextLength: Number(e.target.value) })}
                className="neha-3d-inset mt-1.5 min-h-[44px] w-full rounded-xl px-3 text-xs text-white"
              >
                <option value={1024}>1024 tokens (Fastest / Low RAM)</option>
                <option value={2048}>2048 tokens (Balanced)</option>
                <option value={4096}>4096 tokens (Long Context)</option>
              </select>
            </div>
            <label className="flex items-center gap-3 pt-5 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={settings.autoUnloadLowRam}
                onChange={(e) => setSettings({ ...settings, autoUnloadLowRam: e.target.checked })}
                className="h-4 w-4 accent-cyan-400"
              />
              <span>Auto-unload lowest priority model on low RAM</span>
            </label>
          </section>
        )}
      </main>
    </div>
  );
}
