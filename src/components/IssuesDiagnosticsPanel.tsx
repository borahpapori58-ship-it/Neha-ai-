import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  Info,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  clearIssues,
  exportIssuesText,
  loadIssues,
  logIssue,
  subscribeIssues,
  type AppIssueEntry,
  type IssueSeverity,
} from '../utils/issueLogger';

interface SelfCheckResult {
  label: string;
  ok: boolean;
  detail: string;
}

export function IssuesDiagnosticsPanel() {
  const [issues, setIssues] = useState<AppIssueEntry[]>(() => loadIssues());
  const [filter, setFilter] = useState<'all' | IssueSeverity>('all');
  const [checking, setChecking] = useState(false);
  const [checks, setChecks] = useState<SelfCheckResult[]>([]);
  const [copyMsg, setCopyMsg] = useState('');

  useEffect(() => {
    setIssues(loadIssues());
    return subscribeIssues((next) => setIssues(next));
  }, []);

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;

  const filtered = filter === 'all' ? issues : issues.filter((i) => i.severity === filter);

  const runSelfCheck = async () => {
    setChecking(true);
    const results: SelfCheckResult[] = [];

    // 1. Network status
    results.push({
      label: 'Network Connection',
      ok: navigator.onLine,
      detail: navigator.onLine ? 'Online — cloud & downloads reachable' : 'Offline — local/offline features active',
    });

    // 2. Backend / Health API
    try {
      const resp = await fetch('/api/health');
      results.push({
        label: 'NEHA Server Health',
        ok: resp.ok,
        detail: resp.ok ? `HTTP ${resp.status} OK` : `Unexpected HTTP ${resp.status}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Server unreachable';
      results.push({
        label: 'NEHA Server Health',
        ok: false,
        detail: `${msg} (Normal in pure offline APK mode if using direct Gemini key)`,
      });
      logIssue({
        severity: 'warning',
        source: 'Self-Check',
        message: `Local server health check unreachable: ${msg}`,
      });
    }

    // 3. IndexedDB storage check (used for Avatar Library & Media Studio)
    const idbOk = typeof indexedDB !== 'undefined';
    results.push({
      label: 'IndexedDB Storage (Avatars & Media)',
      ok: idbOk,
      detail: idbOk ? 'Available for unlimited local Blob storage' : 'Unavailable in this WebView',
    });
    if (!idbOk) {
      logIssue({
        severity: 'error',
        source: 'Self-Check',
        message: 'IndexedDB is unavailable; custom videos and 3D avatars cannot persist.',
      });
    }

    // 4. WebGL check (used for 3D GLB/GLTF avatars)
    let webglOk = false;
    try {
      const c = document.createElement('canvas');
      webglOk = Boolean(c.getContext('webgl2') || c.getContext('webgl'));
    } catch {
      webglOk = false;
    }
    results.push({
      label: '3D Avatar Engine (WebGL)',
      ok: webglOk,
      detail: webglOk ? 'WebGL ready for .glb / .gltf 3D avatars' : 'WebGL disabled or unsupported',
    });

    // 5. Microphone capability & permission
    const hasMicApi = Boolean(navigator.mediaDevices?.getUserMedia);
    let micDetail = hasMicApi ? 'Supported by device' : 'mediaDevices.getUserMedia unavailable';
    let micOk = hasMicApi;
    if (hasMicApi && navigator.permissions?.query) {
      try {
        const perm = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        micDetail = `Permission state: ${perm.state}`;
        micOk = perm.state !== 'denied';
        if (perm.state === 'denied') {
          logIssue({
            severity: 'error',
            source: 'Microphone',
            message: 'Microphone permission is blocked. Enable it in browser or Android app settings.',
          });
        }
      } catch {
        // permissions query not supported on some Android WebViews
      }
    }
    results.push({
      label: 'Microphone Access',
      ok: micOk,
      detail: micDetail,
    });

    // 6. LocalStorage quota estimate
    let lsOk = true;
    try {
      const probeKey = '__neha_ls_probe__';
      localStorage.setItem(probeKey, '1');
      localStorage.removeItem(probeKey);
    } catch {
      lsOk = false;
      logIssue({
        severity: 'error',
        source: 'Storage',
        message: 'localStorage write failed or quota exceeded.',
      });
    }
    results.push({
      label: 'Settings Storage (localStorage)',
      ok: lsOk,
      detail: lsOk ? 'Writable' : 'Blocked or full',
    });

    setChecks(results);
    setChecking(false);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportIssuesText());
      setCopyMsg('Report copied!');
      window.setTimeout(() => setCopyMsg(''), 2500);
    } catch {
      setCopyMsg('Copy failed.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-slate-50">Issues &amp; Diagnostics</h2>
          <p className="mt-1 text-sm text-slate-400">
            Real-time log of any errors, warnings, or voice/API/storage problems detected inside NEHA AI.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={checking}
            onClick={() => void runSelfCheck()}
            className="neha-3d-btn-cyan inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Checking…' : 'Run Self-Check'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="neha-3d-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-slate-100"
          >
            <ClipboardCopy className="h-3.5 w-3.5" />
            <span>{copyMsg || 'Copy Report'}</span>
          </button>
          <button
            type="button"
            disabled={issues.length === 0}
            onClick={() => clearIssues()}
            className="neha-3d-btn-danger inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear Log</span>
          </button>
        </div>
      </div>

      {/* Live Counts */}
      <div className="grid grid-cols-3 gap-3">
        <div className="neha-3d-card rounded-2xl p-3.5 text-center">
          <p className="font-mono-tabular text-xl font-bold text-rose-300">{errorCount}</p>
          <p className="text-[11px] text-slate-400">Errors</p>
        </div>
        <div className="neha-3d-card rounded-2xl p-3.5 text-center">
          <p className="font-mono-tabular text-xl font-bold text-amber-300">{warningCount}</p>
          <p className="text-[11px] text-slate-400">Warnings</p>
        </div>
        <div className="neha-3d-card rounded-2xl p-3.5 text-center">
          <p className="font-mono-tabular text-xl font-bold text-cyan-300">{infoCount}</p>
          <p className="text-[11px] text-slate-400">Events / Voice ID</p>
        </div>
      </div>

      {/* Self-Check Results */}
      {checks.length > 0 ? (
        <div className="neha-3d-card space-y-2 rounded-2xl p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-200">Self-Check Results</h3>
          <div className="divide-y divide-sky-400/15">
            {checks.map((item) => (
              <div key={item.label} className="flex items-start justify-between gap-3 py-2 text-xs">
                <div className="flex items-start gap-2">
                  {item.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  )}
                  <div>
                    <p className="font-semibold text-white">{item.label}</p>
                    <p className="text-[11px] text-slate-400">{item.detail}</p>
                  </div>
                </div>
                <span className={`font-semibold ${item.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {item.ok ? 'OK' : 'Issue'}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Filter Bar */}
      <div className="flex flex-wrap gap-2">
        {(['all', 'error', 'warning', 'info'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold capitalize transition ${
              filter === f ? 'neha-3d-btn-accent' : 'neha-3d-btn text-slate-300'
            }`}
          >
            {f === 'all' ? `All (${issues.length})` : f}
          </button>
        ))}
      </div>

      {/* Real Recorded Issues List */}
      <div className="neha-3d-card space-y-2.5 rounded-2xl p-4">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
            <CheckCircle2 className="h-7 w-7 text-emerald-400" />
            <p className="text-sm font-semibold text-white">No problems recorded</p>
            <p className="max-w-md text-xs text-slate-400">
              Any runtime error, failed API call, microphone permission issue, download error, or rejected unknown voice event will appear here automatically.
            </p>
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className={`rounded-xl border p-3 text-xs ${
                item.severity === 'error'
                  ? 'border-rose-400/35 bg-rose-950/25'
                  : item.severity === 'warning'
                  ? 'border-amber-400/35 bg-amber-950/20'
                  : 'border-sky-400/25 bg-[#050816]/55'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  {item.severity === 'error' ? (
                    <AlertCircle className="h-3.5 w-3.5 text-rose-300" />
                  ) : item.severity === 'warning' ? (
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-300" />
                  ) : (
                    <Info className="h-3.5 w-3.5 text-cyan-300" />
                  )}
                  <span className="text-white">{item.source}</span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase text-slate-200">
                    {item.severity}
                  </span>
                </div>
                <span className="font-mono-tabular text-[10px] text-slate-400">{item.timestamp}</span>
              </div>
              <p className="mt-1.5 leading-relaxed text-slate-100">{item.message}</p>
              {item.detail ? (
                <pre className="neha-scroll mt-2 max-h-28 overflow-auto rounded-lg bg-black/40 p-2 font-mono text-[10px] text-slate-300">
                  {item.detail}
                </pre>
              ) : null}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
