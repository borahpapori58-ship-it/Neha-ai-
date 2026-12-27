import { CheckCircle2, Cpu, Wifi, WifiOff } from 'lucide-react';
import { OFFLINE_AI_MODELS } from '../utils/offlineBrain';
import type { AiOperatingMode } from '../types';

interface OfflineAiStudioPanelProps {
  aiMode: AiOperatingMode;
  selectedModelId: string;
  onChangeMode: (mode: AiOperatingMode) => void;
  onSelectModel: (id: string) => void;
}

export function OfflineAiStudioPanel({
  aiMode,
  selectedModelId,
  onChangeMode,
  onSelectModel,
}: OfflineAiStudioPanelProps) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-2xl font-semibold text-slate-50">Offline AI Studio &amp; Modes</h2>
        <p className="mt-1 text-sm text-slate-400">
          Choose Online, Offline, or automatic Hybrid mode. All 10 built-in lightweight local engines work instantly without downloading multi-gigabyte weights.
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {(
          [
            { id: 'hybrid', label: 'Hybrid Mode (Auto)', desc: 'Best Gemini online + instant offline fallback', icon: Cpu },
            { id: 'online', label: 'Online Mode', desc: 'Gemini cloud AI & live voice first', icon: Wifi },
            { id: 'offline', label: 'Offline Mode', desc: '100% local engines, zero internet needed', icon: WifiOff },
          ] as Array<{ id: AiOperatingMode; label: string; desc: string; icon: typeof Cpu }>
        ).map((m) => {
          const Icon = m.icon;
          const active = aiMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onChangeMode(m.id)}
              className={`rounded-2xl p-4 text-left transition-all ${
                active ? 'neha-3d-btn-accent text-white' : 'neha-3d-card text-slate-200'
              }`}
            >
              <div className="flex items-center gap-2">
                <Icon className="h-4 w-4 shrink-0" />
                <span className="text-sm font-bold">{m.label}</span>
              </div>
              <p className="mt-1 text-[11px] opacity-85">{m.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Auto vs Manual Category Selector */}
      <div className="neha-3d-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <div>
          <p className="text-sm font-semibold text-white">Offline Category Routing</p>
          <p className="text-xs text-slate-400">Automatically pick the best local engine based on your message, or pin one category manually.</p>
        </div>
        <select
          value={selectedModelId}
          onChange={(e) => onSelectModel(e.target.value)}
          className="neha-3d-inset min-w-[210px] rounded-xl px-3 py-2 text-xs text-white"
        >
          <option value="auto">Automatic Selection (Recommended)</option>
          {OFFLINE_AI_MODELS.map((m) => (
            <option key={m.id} value={m.id}>{m.category}</option>
          ))}
        </select>
      </div>

      {/* 10 Honest Local Model Categories */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {OFFLINE_AI_MODELS.map((model) => {
          const active = selectedModelId === model.id;
          return (
            <div
              key={model.id}
              className={`neha-3d-card flex flex-col justify-between gap-2 rounded-2xl p-4 ${
                active ? 'border-cyan-400/60' : ''
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-white">{model.category}</p>
                    <p className="text-[11px] text-cyan-300">{model.name} v{model.version}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                    <CheckCircle2 className="h-3 w-3" />Ready
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-300">{model.capabilities}</p>
                <p className="mt-1 text-[10px] text-slate-400">
                  {model.sizeLabel} · RAM: {model.ramRequired} · {model.languages}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectModel(active ? 'auto' : model.id)}
                className={`mt-1 inline-flex h-8 w-fit items-center rounded-lg px-3 text-[11px] font-semibold ${
                  active ? 'neha-3d-btn-accent' : 'neha-3d-btn'
                }`}
              >
                {active ? 'Pinned Active' : 'Use Manually'}
              </button>
            </div>
          );
        })}
      </div>

      <p className="rounded-xl border border-sky-400/20 bg-[#070B1E]/60 p-3 text-[11px] text-slate-300">
        Honest Technical Note: Large multi-billion-parameter GGUF offline LLM weights and Vosk zip packs are not pre-bundled in the APK so install size stays fast and mobile-friendly. All 10 local engines above are genuine deterministic/rule-based specialists ready immediately offline.
      </p>
    </div>
  );
}
