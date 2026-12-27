export type ThemeMode = 'default' | 'light' | 'custom';

export interface ThemeConfig {
  mode: ThemeMode;
  primary: string;   // hex color A
  secondary: string; // hex color B
  bg: string;        // background base hex
  mixRatio: number;  // 0..100 (0 = 100% primary, 100 = 100% secondary)
}

export const DEFAULT_THEME_CONFIG: ThemeConfig = {
  mode: 'default',
  primary: '#9333ea',
  secondary: '#06b6d4',
  bg: '#050614',
  mixRatio: 50,
};

export const THEME_COLOR_TABLE: Array<{ name: string; hex: string }> = [
  { name: 'Cosmic Violet', hex: '#9333ea' },
  { name: 'Neon Magenta', hex: '#d946ef' },
  { name: 'Hot Rose', hex: '#f43f5e' },
  { name: 'Cherry Red', hex: '#dc2626' },
  { name: 'Sunset Coral', hex: '#fb7185' },
  { name: 'Peach Glow', hex: '#fb923c' },
  { name: 'Royal Gold', hex: '#eab308' },
  { name: 'Amber Honey', hex: '#f59e0b' },
  { name: 'Lime Pulse', hex: '#84cc16' },
  { name: 'Emerald Mint', hex: '#10b981' },
  { name: 'Jade Teal', hex: '#14b8a6' },
  { name: 'Aqua Cyan', hex: '#06b6d4' },
  { name: 'Sky Neon', hex: '#0ea5e9' },
  { name: 'Electric Blue', hex: '#2563eb' },
  { name: 'Indigo Night', hex: '#4f46e5' },
  { name: 'Soft Lavender', hex: '#a78bfa' },
  { name: 'Midnight Navy', hex: '#0b1026' },
  { name: 'Deep Plum', hex: '#1f0b2e' },
  { name: 'Forest Dusk', hex: '#06201a' },
  { name: 'Warm Charcoal', hex: '#1f1b18' },
  { name: 'Soft Cream', hex: '#fdf8f3' },
  { name: 'Ice White', hex: '#f1f5f9' },
  { name: 'Blush Mist', hex: '#fdf2f8' },
  { name: 'Mint Mist', hex: '#ecfdf5' },
];

const STORAGE_KEY = 'neha_ai_theme_v1';

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return { r: 147, g: 51, b: 234 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function mixHexColors(hexA: string, hexB: string, ratioPct: number): string {
  const t = Math.max(0, Math.min(1, ratioPct / 100));
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
}

export function isLightHex(hex: string): boolean {
  const { r, g, b } = hexToRgb(hex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.58;
}

export function loadThemeConfig(): ThemeConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_THEME_CONFIG;
    const parsed = JSON.parse(raw) as Partial<ThemeConfig>;
    return {
      ...DEFAULT_THEME_CONFIG,
      ...parsed,
      mode: parsed.mode === 'light' || parsed.mode === 'custom' ? parsed.mode : 'default',
      mixRatio: typeof parsed.mixRatio === 'number' ? Math.max(0, Math.min(100, parsed.mixRatio)) : 50,
    };
  } catch {
    return DEFAULT_THEME_CONFIG;
  }
}

export function saveThemeConfig(cfg: ThemeConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export function applyThemeToDocument(cfg: ThemeConfig): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-neha-theme', cfg.mode);

  if (cfg.mode === 'default') {
    root.removeAttribute('style');
    return;
  }

  if (cfg.mode === 'light') {
    root.style.setProperty('--neha-bg', '#f1f5fb');
    root.style.setProperty('--neha-surface', 'rgba(255, 255, 255, 0.94)');
    root.style.setProperty('--neha-surface-alt', '#e8eef8');
    root.style.setProperty('--neha-surface-border', 'rgba(99, 102, 241, 0.28)');
    root.style.setProperty('--neha-text', '#0f172a');
    root.style.setProperty('--neha-text-muted', '#475569');
    root.style.setProperty('--neha-primary', '#6366f1');
    root.style.setProperty('--neha-secondary', '#0284c7');
    root.style.setProperty('--neha-mixed', '#2563eb');
    root.style.setProperty('--neha-glow', 'rgba(99, 102, 241, 0.22)');
    root.style.setProperty('--neha-glow-2', 'rgba(14, 165, 233, 0.18)');
    root.style.setProperty('--neha-inset-bg', '#ffffff');
    root.style.setProperty('--neha-shadow', 'rgba(30, 41, 59, 0.14)');
    return;
  }

  // Custom / mixed color theme
  const mixed = mixHexColors(cfg.primary, cfg.secondary, cfg.mixRatio);
  const bgIsLight = isLightHex(cfg.bg);
  const bgRgb = hexToRgb(cfg.bg);
  const priRgb = hexToRgb(cfg.primary);
  const secRgb = hexToRgb(cfg.secondary);
  const mixRgb = hexToRgb(mixed);

  const surfaceHex = bgIsLight
    ? mixHexColors(cfg.bg, '#ffffff', 65)
    : mixHexColors(cfg.bg, mixed, 16);
  const surfaceAltHex = bgIsLight
    ? mixHexColors(cfg.bg, mixed, 12)
    : mixHexColors(cfg.bg, mixed, 24);
  const insetHex = bgIsLight
    ? mixHexColors(cfg.bg, '#ffffff', 82)
    : mixHexColors(cfg.bg, '#000000', 42);

  root.style.setProperty('--neha-bg', cfg.bg);
  root.style.setProperty('--neha-bg-rgb', `${bgRgb.r}, ${bgRgb.g}, ${bgRgb.b}`);
  root.style.setProperty('--neha-surface', bgIsLight ? `rgba(255,255,255,0.92)` : surfaceHex);
  root.style.setProperty('--neha-surface-alt', surfaceAltHex);
  root.style.setProperty('--neha-surface-border', `rgba(${mixRgb.r}, ${mixRgb.g}, ${mixRgb.b}, ${bgIsLight ? 0.42 : 0.52})`);
  root.style.setProperty('--neha-text', bgIsLight ? '#0f172a' : '#f8fafc');
  root.style.setProperty('--neha-text-muted', bgIsLight ? '#334155' : '#cbd5e1');
  root.style.setProperty('--neha-primary', cfg.primary);
  root.style.setProperty('--neha-secondary', cfg.secondary);
  root.style.setProperty('--neha-mixed', mixed);
  root.style.setProperty('--neha-glow', `rgba(${priRgb.r}, ${priRgb.g}, ${priRgb.b}, 0.34)`);
  root.style.setProperty('--neha-glow-2', `rgba(${secRgb.r}, ${secRgb.g}, ${secRgb.b}, 0.30)`);
  root.style.setProperty('--neha-inset-bg', insetHex);
  root.style.setProperty('--neha-shadow', bgIsLight ? 'rgba(15, 23, 42, 0.16)' : 'rgba(0, 0, 0, 0.72)');
  root.setAttribute('data-neha-polarity', bgIsLight ? 'light' : 'dark');
}
