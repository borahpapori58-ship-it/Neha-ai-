import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Mic,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  enrollOwnerVoice,
  matchSpeakerProfiles,
  mergeVoiceProfiles,
  recordVoiceSample,
  VOICE_TEST_DURATION_MS,
  type EnrollCancelToken,
  type EnrollProgressInfo,
} from '../utils/ownerVoice';
import { makeId } from '../utils/storage';
import type {
  AuthorizedVoiceProfile,
  VoiceIdentityPolicy,
  VoiceMatchResult,
} from '../types';

interface VoiceIdentityPanelProps {
  profiles: AuthorizedVoiceProfile[];
  policy: VoiceIdentityPolicy;
  filterEnabled: boolean;
  onSaveProfiles: (next: AuthorizedVoiceProfile[]) => void;
  onChangePolicy: (policy: VoiceIdentityPolicy) => void;
  onToggleFilter: (enabled: boolean) => void;
}

export function VoiceIdentityPanel({
  profiles,
  policy,
  filterEnabled,
  onSaveProfiles,
  onChangePolicy,
  onToggleFilter,
}: VoiceIdentityPanelProps) {
  const [enrollingId, setEnrollingId] = useState<string | null>(null); // 'new' or profile.id
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<'owner' | 'family' | 'authorized'>('family');
  const [showAddForm, setShowAddForm] = useState(false);
  const [progress, setProgress] = useState<EnrollProgressInfo | null>(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  // Live test state
  const [testing, setTesting] = useState(false);
  const [testPct, setTestPct] = useState(0);
  const [testResult, setTestResult] = useState<VoiceMatchResult | null>(null);

  const cancelRef = useRef<EnrollCancelToken | null>(null);

  const flash = (msg: string) => {
    setSuccessMsg(msg);
    window.setTimeout(() => setSuccessMsg((c) => (c === msg ? '' : c)), 3500);
  };

  const handleStartEnroll = async (mode: 'new' | 'add_sample' | 'replace', targetProfile?: AuthorizedVoiceProfile) => {
    const label = mode === 'new' ? (newName.trim() || (profiles.length === 0 ? 'Owner' : `User ${profiles.length + 1}`)) : targetProfile?.name || 'Owner';
    setError('');
    setTestResult(null);
    const token: EnrollCancelToken = { cancelled: false };
    cancelRef.current = token;
    setEnrollingId(mode === 'new' ? 'new' : targetProfile?.id || 'owner');
    setProgress({
      pct: 0,
      elapsedSec: 0,
      remainingSec: 20,
      rms: 0,
      clipping: false,
      validSamples: 0,
      qualityHint: 'Starting 20-second microphone recording…',
    });

    try {
      const res = await enrollOwnerVoice((_pct, info) => {
        if (info) setProgress(info);
      }, token);

      if (mode === 'new') {
        const roleToUse = profiles.length === 0 ? 'owner' : newRole;
        const created: AuthorizedVoiceProfile = {
          ...res.profile,
          id: makeId('vp'),
          name: label,
          role: roleToUse,
          enabled: true,
          qualityScore: res.qualityScore,
        };
        const next = [...profiles, created];
        onSaveProfiles(next);
        onToggleFilter(true);
        setShowAddForm(false);
        setNewName('');
        flash(`Enrolled "${label}" (20s sample, quality ${res.qualityScore}%).`);
      } else if (targetProfile) {
        const updated =
          mode === 'add_sample'
            ? mergeVoiceProfiles(targetProfile, res)
            : {
                ...targetProfile,
                ...res.profile,
                qualityScore: res.qualityScore,
              };
        onSaveProfiles(profiles.map((p) => (p.id === targetProfile.id ? updated : p)));
        flash(
          mode === 'add_sample'
            ? `Added 20s sample to "${label}" (${updated.samplesCount} samples total).`
            : `Re-enrolled "${label}" with fresh 20s sample.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Voice enrollment failed.';
      if (msg !== 'Recording cancelled.') {
        setError(msg);
      }
    } finally {
      cancelRef.current = null;
      setEnrollingId(null);
      setProgress(null);
    }
  };

  const handleCancelEnroll = () => {
    if (cancelRef.current) cancelRef.current.cancelled = true;
  };

  const handleRunTest = async () => {
    if (profiles.filter((p) => p.enabled).length === 0) {
      setError('Please enroll at least one authorized voice first.');
      return;
    }
    setError('');
    setTestResult(null);
    setTesting(true);
    setTestPct(0);
    const token: EnrollCancelToken = { cancelled: false };
    cancelRef.current = token;
    try {
      const res = await recordVoiceSample(
        VOICE_TEST_DURATION_MS,
        (info) => setTestPct(info.pct),
        token
      );
      const audioQuality: 'good' | 'fair' | 'poor' =
        res.qualityScore >= 75 ? 'good' : res.qualityScore >= 58 ? 'fair' : 'poor';
      const match = matchSpeakerProfiles(
        {
          avgPitchHz: res.profile.avgPitchHz,
          spectralCentroid: res.profile.spectralCentroid,
          rolloff85Hz: res.profile.rolloff85Hz ?? res.profile.spectralCentroid * 1.4,
          flatness: res.profile.flatness ?? 0.2,
          zcr: res.profile.zcr,
          bands: res.profile.bands,
          legacyBands: res.profile.bands.slice(0, 8),
        },
        profiles,
        policy,
        audioQuality
      );
      setTestResult(match);
      if (match.status === 'authorized' && match.matchedProfile) {
        onSaveProfiles(
          profiles.map((p) =>
            p.id === match.matchedProfile?.id
              ? { ...p, lastMatchedAt: new Date().toLocaleTimeString() }
              : p
          )
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice test failed.');
    } finally {
      cancelRef.current = null;
      setTesting(false);
    }
  };

  return (
    <div className="neha-3d-card space-y-4 rounded-2xl p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-fuchsia-300" />
            <h3 className="text-sm font-bold text-white">
              Voice Identity Studio (20-Second Strict Multi-Speaker Recognition)
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Language-independent 20-band vocal-tract fingerprint: works in Hindi, Assamese, Bengali, English, or any language. Unknown voices are strictly rejected (fail-closed). If you enrolled before this upgrade, tap <strong>Redo</strong> for maximum accuracy.
          </p>
        </div>

        <button
          type="button"
          disabled={Boolean(enrollingId) || testing}
          onClick={() => setShowAddForm((v) => !v)}
          className="neha-3d-btn-accent inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold disabled:opacity-50"
        >
          <UserPlus className="h-3.5 w-3.5" />
          <span>Add New Voice</span>
        </button>
      </div>

      {/* Add new voice form */}
      {showAddForm && !enrollingId ? (
        <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-cyan-400/25 bg-[#070B1E]/75 p-3 sm:grid-cols-[1fr_140px_auto]">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Name (e.g. Owner, Mom, Rahul)"
            className="neha-3d-inset rounded-lg px-3 py-2 text-xs text-white"
          />
          <select
            value={profiles.length === 0 ? 'owner' : newRole}
            onChange={(e) => setNewRole(e.target.value as 'owner' | 'family' | 'authorized')}
            className="neha-3d-inset rounded-lg px-2.5 py-2 text-xs text-white"
          >
            <option value="owner">Owner</option>
            <option value="family">Family Member</option>
            <option value="authorized">Authorized User</option>
          </select>
          <button
            type="button"
            onClick={() => handleStartEnroll('new')}
            className="neha-3d-btn-cyan inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-bold"
          >
            <Mic className="h-3.5 w-3.5" />
            <span>Record 20s</span>
          </button>
        </div>
      ) : null}

      {/* Active 20-second recording countdown */}
      {enrollingId && progress ? (
        <div className="space-y-2 rounded-xl border border-fuchsia-400/40 bg-fuchsia-950/25 p-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-fuchsia-200">
              Recording Voice Profile… {progress.remainingSec}s remaining ({progress.pct}%)
            </span>
            <button
              type="button"
              onClick={handleCancelEnroll}
              className="neha-3d-btn-danger inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Cancel</span>
            </button>
          </div>
          <div className="neha-3d-inset h-3 w-full overflow-hidden rounded-full">
            <div
              className="h-full bg-gradient-to-r from-fuchsia-400 via-pink-400 to-cyan-400 transition-all duration-100"
              style={{ width: `${progress.pct}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className={progress.clipping ? 'text-rose-300' : 'text-cyan-200'}>
              {progress.qualityHint}
            </span>
            <span className="font-mono-tabular text-slate-300">
              Captured frames: {progress.validSamples}
            </span>
          </div>
          <p className="text-[11px] italic text-slate-300">
            Speak naturally for 20 seconds: count 1–10, say &ldquo;Hey Neha, this is my voice&rdquo;, and talk normally in Hindi or English.
          </p>
        </div>
      ) : null}

      {error ? <p className="rounded-lg border border-rose-400/35 bg-rose-950/35 px-3 py-2 text-xs text-rose-200">{error}</p> : null}
      {successMsg ? <p className="rounded-lg border border-emerald-400/35 bg-emerald-950/35 px-3 py-2 text-xs text-emerald-200">{successMsg}</p> : null}

      {/* Authorized Profiles List */}
      <div className="space-y-2">
        {profiles.length === 0 ? (
          <div className="rounded-xl border border-dashed border-sky-400/25 p-4 text-center text-xs text-slate-400">
            No voice profiles enrolled yet. Tap <strong>Add New Voice</strong> to record a 20-second voice profile.
          </div>
        ) : (
          profiles.map((prof) => (
            <div
              key={prof.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/20 bg-[#070B1E]/65 p-3"
            >
              <div className="min-w-0 flex-1">
                {editingId === prof.id ? (
                  <div className="flex items-center gap-2">
                    <input
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="neha-3d-inset rounded-lg px-2 py-1 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (editingName.trim()) {
                          onSaveProfiles(
                            profiles.map((p) => (p.id === prof.id ? { ...p, name: editingName.trim() } : p))
                          );
                        }
                        setEditingId(null);
                      }}
                      className="neha-3d-btn-cyan rounded-lg px-2 py-1 text-[11px] font-bold"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-white">{prof.name}</span>
                    <span className="rounded-md bg-indigo-500/25 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-cyan-200">
                      {prof.role}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {prof.samplesCount || 1} sample(s) · ~{prof.avgPitchHz} Hz
                      {prof.qualityScore ? ` · Q${prof.qualityScore}%` : ''}
                    </span>
                  </div>
                )}
                <p className="mt-0.5 text-[10px] text-slate-400">
                  Enrolled {prof.enrolledAt}
                  {prof.lastMatchedAt ? ` · Last matched ${prof.lastMatchedAt}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={Boolean(enrollingId)}
                  onClick={() => handleStartEnroll('add_sample', prof)}
                  title="Add another 20s sample to improve accuracy"
                  className="neha-3d-btn inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[11px]"
                >
                  <Plus className="h-3 w-3" />+20s
                </button>
                <button
                  type="button"
                  disabled={Boolean(enrollingId)}
                  onClick={() => handleStartEnroll('replace', prof)}
                  title="Re-enroll fresh 20s sample"
                  className="neha-3d-btn inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[11px]"
                >
                  <RefreshCw className="h-3 w-3" />Redo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(prof.id);
                    setEditingName(prof.name);
                  }}
                  className="neha-3d-btn inline-flex h-8 items-center rounded-lg px-2 text-[11px]"
                >
                  Rename
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSaveProfiles(
                      profiles.map((p) => (p.id === prof.id ? { ...p, enabled: !p.enabled } : p))
                    )
                  }
                  className={`inline-flex h-8 items-center rounded-lg px-2 text-[11px] font-semibold ${
                    prof.enabled ? 'neha-3d-btn-emerald' : 'neha-3d-btn text-slate-400'
                  }`}
                >
                  {prof.enabled ? 'Active' : 'Disabled'}
                </button>
                <button
                  type="button"
                  onClick={() => onSaveProfiles(profiles.filter((p) => p.id !== prof.id))}
                  aria-label={`Delete ${prof.name}`}
                  className="neha-3d-btn-danger inline-flex h-8 w-8 items-center justify-center rounded-lg"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Policy & Filter Controls */}
      <div className="grid grid-cols-1 gap-3 border-t border-sky-400/20 pt-3 sm:grid-cols-2">
        <label className="space-y-1 text-xs">
          <span className="font-semibold text-slate-200">Recognition Policy</span>
          <select
            value={policy}
            onChange={(e) => onChangePolicy(e.target.value as VoiceIdentityPolicy)}
            className="neha-3d-inset w-full rounded-xl px-3 py-2 text-xs text-white"
          >
            <option value="authorized_only">Policy A: Owner / Authorized Only</option>
            <option value="multi_authorized">Policy B: Multiple Enrolled Users</option>
          </select>
        </label>

        <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/20 bg-[#070B1E]/55 px-3 py-2">
          <div>
            <p className="text-xs font-semibold text-slate-100">Enforce Voice Filter</p>
            <p className="text-[10px] text-slate-400">Reject unknown voices when enabled</p>
          </div>
          <input
            type="checkbox"
            checked={filterEnabled && profiles.length > 0}
            disabled={profiles.length === 0}
            onChange={(e) => onToggleFilter(e.target.checked)}
            className="h-5 w-5 accent-cyan-400"
          />
        </div>
      </div>

      {/* Voice Identity Testing */}
      <div className="space-y-2.5 border-t border-sky-400/20 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-cyan-200">Test Voice Recognition</span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={testing || Boolean(enrollingId) || profiles.length === 0}
              onClick={handleRunTest}
              className="neha-3d-btn-cyan inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold disabled:opacity-50"
            >
              <Mic className="h-3.5 w-3.5" />
              <span>{testing ? `Testing… ${testPct}%` : 'Test Speaker (4.5s)'}</span>
            </button>
            {profiles.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  onSaveProfiles([]);
                  onToggleFilter(false);
                  setTestResult(null);
                }}
                className="neha-3d-btn-danger inline-flex h-9 items-center rounded-xl px-3 text-xs font-semibold"
              >
                Delete All
              </button>
            ) : null}
          </div>
        </div>

        {testResult ? (
          <div
            className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
              testResult.status === 'authorized'
                ? 'border-emerald-400/40 bg-emerald-950/30 text-emerald-100'
                : testResult.status === 'uncertain'
                ? 'border-amber-400/40 bg-amber-950/30 text-amber-100'
                : 'border-rose-400/40 bg-rose-950/30 text-rose-100'
            }`}
          >
            {testResult.status === 'authorized' ? (
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
            ) : testResult.status === 'uncertain' ? (
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            )}
            <div className="space-y-0.5">
              <p className="font-semibold">
                {testResult.status === 'authorized'
                  ? `Authorized: ${testResult.matchedProfile?.name}`
                  : testResult.status === 'uncertain'
                  ? 'Uncertain Speaker'
                  : 'Unknown Speaker (Rejected)'}{' '}
                — {Math.round(testResult.confidence * 100)}% match · Quality: {testResult.audioQuality}
              </p>
              <p className="text-[11px] opacity-90">{testResult.reason}</p>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
