import { Blend, Check, Palette, RotateCcw, Sparkles, Sun } from 'lucide-react';
import {
  DEFAULT_THEME_CONFIG,
  isLightHex,
  mixHexColors,
  THEME_COLOR_TABLE,
  type ThemeConfig,
  type ThemeMode,
} from '../utils/themeStore';

interface ThemeSettingsPanelProps {
  theme: ThemeConfig;
  onChangeTheme: (next: ThemeConfig) => void;
}

export function ThemeSettingsPanel({ theme, onChangeTheme }: ThemeSettingsPanelProps) {
  const mixed = mixHexColors(theme.primary, theme.secondary, theme.mixRatio);
  const bgLight = isLightHex(theme.bg);

  const setMode = (mode: ThemeMode) => {
    if (mode === 'default') {
      onChangeTheme({ ...DEFAULT_THEME_CONFIG, mode: 'default' });
    } else {
      onChangeTheme({ ...theme, mode });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-slate-50">NEHA App Theme</h2>
          <p className="mt-1 text-sm text-slate-400">
            Choose NEHA&rsquo;s original cosmic theme, a clean Light theme, or build your own custom color mix from the color table.
          </p>
        </div>
        {theme.mode !== 'default' ? (
          <button
            type="button"
            onClick={() => setMode('default')}
            className="neha-3d-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Default</span>
          </button>
        ) : null}
      </div>

      {/* 3 Primary Theme Cards: Default / Light / Choose */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => setMode('default')}
          className={`neha-3d-card flex flex-col items-start gap-2 rounded-2xl p-4 text-left transition ${
            theme.mode === 'default'
              ? 'ring-2 ring-cyan-300 shadow-[0_0_24px_rgba(34,211,238,0.35)]'
              : 'opacity-85 hover:opacity-100'
          }`}
        >
          <div className="flex w-full items-center justify-between">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-600 via-indigo-700 to-cyan-500 text-white">
              <Sparkles className="h-4 w-4" />
            </span>
            {theme.mode === 'default' ? <Check className="h-4 w-4 text-cyan-300" /> : null}
          </div>
          <div>
            <p className="text-sm font-bold text-white">Default</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Original NEHA cosmic dark neon look
            </p>
          </div>
          <div className="flex w-full gap-1.5 pt-1">
            <span className="h-3 flex-1 rounded-full bg-[#050614] border border-white/20" />
            <span className="h-3 flex-1 rounded-full bg-[#9333ea]" />
            <span className="h-3 flex-1 rounded-full bg-[#06b6d4]" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMode('light')}
          className={`neha-3d-card flex flex-col items-start gap-2 rounded-2xl p-4 text-left transition ${
            theme.mode === 'light'
              ? 'ring-2 ring-indigo-400 shadow-[0_0_24px_rgba(99,102,241,0.35)]'
              : 'opacity-85 hover:opacity-100'
          }`}
        >
          <div className="flex w-full items-center justify-between">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-200 via-white to-indigo-200 text-indigo-700">
              <Sun className="h-4 w-4" />
            </span>
            {theme.mode === 'light' ? <Check className="h-4 w-4 text-cyan-300" /> : null}
          </div>
          <div>
            <p className="text-sm font-bold text-white">Light</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Clean bright daytime interface
            </p>
          </div>
          <div className="flex w-full gap-1.5 pt-1">
            <span className="h-3 flex-1 rounded-full bg-[#f1f5fb] border border-slate-400/40" />
            <span className="h-3 flex-1 rounded-full bg-[#6366f1]" />
            <span className="h-3 flex-1 rounded-full bg-[#0284c7]" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMode('custom')}
          className={`neha-3d-card flex flex-col items-start gap-2 rounded-2xl p-4 text-left transition ${
            theme.mode === 'custom'
              ? 'ring-2 ring-fuchsia-400 shadow-[0_0_24px_rgba(232,121,249,0.35)]'
              : 'opacity-85 hover:opacity-100'
          }`}
        >
          <div className="flex w-full items-center justify-between">
            <span
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-white"
              style={{ background: `linear-gradient(135deg, ${theme.primary}, ${mixed}, ${theme.secondary})` }}
            >
              <Palette className="h-4 w-4" />
            </span>
            {theme.mode === 'custom' ? <Check className="h-4 w-4 text-cyan-300" /> : null}
          </div>
          <div>
            <p className="text-sm font-bold text-white">Choose</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Color table + live color mixer
            </p>
          </div>
          <div className="flex w-full gap-1.5 pt-1">
            <span className="h-3 flex-1 rounded-full border border-white/25" style={{ backgroundColor: theme.bg }} />
            <span className="h-3 flex-1 rounded-full" style={{ backgroundColor: theme.primary }} />
            <span className="h-3 flex-1 rounded-full" style={{ backgroundColor: mixed }} />
            <span className="h-3 flex-1 rounded-full" style={{ backgroundColor: theme.secondary }} />
          </div>
        </button>
      </div>

      {/* Interactive Color Table & Color Mixer (shown when Choose is active) */}
      {theme.mode === 'custom' ? (
        <div className="neha-3d-card space-y-5 rounded-2xl p-4 sm:p-5">
          {/* Color Mixer Header & Live Preview */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Blend className="h-4 w-4 text-fuchsia-300" />
              <h3 className="text-sm font-bold text-white">Color Table &amp; Live Color Mixer</h3>
            </div>
            <span className="font-mono-tabular rounded-lg border border-sky-400/30 bg-[#050816]/60 px-2.5 py-1 text-[11px] text-cyan-200">
              Mixed Result: {mixed.toUpperCase()} ({bgLight ? 'Light BG' : 'Dark BG'})
            </span>
          </div>

          {/* Live Preview Banner */}
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 transition-all"
            style={{
              background: `linear-gradient(135deg, ${theme.bg}, ${mixHexColors(theme.bg, mixed, 22)})`,
              borderColor: mixed,
              color: bgLight ? '#0f172a' : '#f8fafc',
            }}
          >
            <div>
              <p className="font-display text-lg font-bold">NEHA AI Theme Preview</p>
              <p className="text-xs opacity-80">
                Color A ({theme.primary.toUpperCase()}) + Color B ({theme.secondary.toUpperCase()}) → {mixed.toUpperCase()}
              </p>
            </div>
            <span
              className="rounded-xl px-4 py-2 text-xs font-bold text-white shadow-md"
              style={{
                background: `linear-gradient(135deg, ${theme.primary}, ${mixed}, ${theme.secondary})`,
              }}
            >
              Active Button Style
            </span>
          </div>

          {/* Custom Color Inputs (Color A, Color B, Background) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex items-center justify-between gap-3 rounded-xl border border-sky-400/20 bg-[#050816]/50 px-3 py-2.5">
              <div>
                <p className="text-xs font-semibold text-white">Color A (Primary)</p>
                <p className="font-mono-tabular text-[10px] text-slate-400">{theme.primary.toUpperCase()}</p>
              </div>
              <input
                type="color"
                value={theme.primary}
                onChange={(e) => onChangeTheme({ ...theme, mode: 'custom', primary: e.target.value })}
                className="h-9 w-12 cursor-pointer rounded-lg border border-white/25 bg-transparent"
              />
            </label>

            <label className="flex items-center justify-between gap-3 rounded-xl border border-sky-400/20 bg-[#050816]/50 px-3 py-2.5">
              <div>
                <p className="text-xs font-semibold text-white">Color B (Secondary)</p>
                <p className="font-mono-tabular text-[10px] text-slate-400">{theme.secondary.toUpperCase()}</p>
              </div>
              <input
                type="color"
                value={theme.secondary}
                onChange={(e) => onChangeTheme({ ...theme, mode: 'custom', secondary: e.target.value })}
                className="h-9 w-12 cursor-pointer rounded-lg border border-white/25 bg-transparent"
              />
            </label>

            <label className="flex items-center justify-between gap-3 rounded-xl border border-sky-400/20 bg-[#050816]/50 px-3 py-2.5">
              <div>
                <p className="text-xs font-semibold text-white">Background Base</p>
                <p className="font-mono-tabular text-[10px] text-slate-400">{theme.bg.toUpperCase()}</p>
              </div>
              <input
                type="color"
                value={theme.bg}
                onChange={(e) => onChangeTheme({ ...theme, mode: 'custom', bg: e.target.value })}
                className="h-9 w-12 cursor-pointer rounded-lg border border-white/25 bg-transparent"
              />
            </label>
          </div>

          {/* Color Mixer Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">Color Mix Blend (Color A ↔ Color B)</span>
              <span className="font-mono-tabular text-cyan-200">
                {100 - theme.mixRatio}% A / {theme.mixRatio}% B
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={theme.mixRatio}
              onChange={(e) =>
                onChangeTheme({ ...theme, mode: 'custom', mixRatio: Number(e.target.value) })
              }
              className="neha-3d-range"
            />
            <div
              className="h-3 w-full rounded-full border border-white/20"
              style={{
                background: `linear-gradient(90deg, ${theme.primary}, ${mixed}, ${theme.secondary})`,
              }}
            />
          </div>

          {/* Full 24-Color Table — Tap to apply as Primary, Secondary, or BG */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-slate-200">
              Color Table (Click any color to set Color A; Shift+Click or use buttons for Color B / Background)
            </p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {THEME_COLOR_TABLE.map((swatch) => {
                const isA = theme.primary.toLowerCase() === swatch.hex.toLowerCase();
                const isB = theme.secondary.toLowerCase() === swatch.hex.toLowerCase();
                const isBg = theme.bg.toLowerCase() === swatch.hex.toLowerCase();
                return (
                  <div
                    key={swatch.hex}
                    className={`group flex flex-col gap-1.5 rounded-xl border p-2 transition ${
                      isA || isB || isBg
                        ? 'border-white/75 bg-white/10'
                        : 'border-white/15 bg-[#050816]/45 hover:border-white/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        if (e.shiftKey) {
                          onChangeTheme({ ...theme, mode: 'custom', secondary: swatch.hex });
                        } else {
                          onChangeTheme({ ...theme, mode: 'custom', primary: swatch.hex });
                        }
                      }}
                      title={`${swatch.name} (${swatch.hex})`}
                      className="h-9 w-full rounded-lg border border-black/25 shadow-inner"
                      style={{ backgroundColor: swatch.hex }}
                    />
                    <span className="truncate text-[10px] font-medium text-slate-200">{swatch.name}</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => onChangeTheme({ ...theme, mode: 'custom', primary: swatch.hex })}
                        className={`flex-1 rounded px-1 py-0.5 text-[9px] font-bold ${
                          isA ? 'bg-white text-slate-900' : 'bg-white/10 text-slate-300 hover:bg-white/20'
                        }`}
                      >
                        A
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeTheme({ ...theme, mode: 'custom', secondary: swatch.hex })}
                        className={`flex-1 rounded px-1 py-0.5 text-[9px] font-bold ${
                          isB ? 'bg-white text-slate-900' : 'bg-white/10 text-slate-300 hover:bg-white/20'
                        }`}
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeTheme({ ...theme, mode: 'custom', bg: swatch.hex })}
                        className={`flex-1 rounded px-1 py-0.5 text-[9px] font-bold ${
                          isBg ? 'bg-white text-slate-900' : 'bg-white/10 text-slate-300 hover:bg-white/20'
                        }`}
                      >
                        BG
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
