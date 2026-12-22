import { useEffect, useRef } from 'react';
import type { OrbState } from '../types';

interface NehaOrbCanvasProps {
  state: OrbState;
  audioLevel?: number; // 0..1 live mic energy when listening
  size?: number;
  label?: string;
}

interface OrbParticle {
  angle: number;
  radiusRatio: number;
  speed: number;
  tilt: number;
  size: number;
  alpha: number;
  phase: number;
}

interface PaletteConfig {
  coreR: number;
  coreG: number;
  coreB: number;
  midR: number;
  midG: number;
  midB: number;
  edgeR: number;
  edgeG: number;
  edgeB: number;
  speedMult: number;
  waveAmp: number;
  pulseSpeed: number;
}

const STATE_PALETTES: Record<OrbState, PaletteConfig> = {
  idle: {
    coreR: 125,
    coreG: 211,
    coreB: 252,
    midR: 14,
    midG: 165,
    midB: 233,
    edgeR: 29,
    edgeG: 78,
    edgeB: 216,
    speedMult: 0.45,
    waveAmp: 0.018,
    pulseSpeed: 1.5,
  },
  listening: {
    coreR: 165,
    coreG: 243,
    coreB: 252,
    midR: 6,
    midG: 182,
    midB: 212,
    edgeR: 37,
    edgeG: 99,
    edgeB: 235,
    speedMult: 1.05,
    waveAmp: 0.042,
    pulseSpeed: 3.1,
  },
  thinking: {
    coreR: 186,
    coreG: 230,
    coreB: 253,
    midR: 56,
    midG: 189,
    midB: 248,
    edgeR: 59,
    edgeG: 130,
    edgeB: 246,
    speedMult: 1.75,
    waveAmp: 0.032,
    pulseSpeed: 4.0,
  },
  speaking: {
    coreR: 224,
    coreG: 242,
    coreB: 254,
    midR: 34,
    midG: 211,
    midB: 238,
    edgeR: 2,
    edgeG: 132,
    edgeB: 199,
    speedMult: 1.25,
    waveAmp: 0.048,
    pulseSpeed: 3.6,
  },
};

function createParticles(count: number): OrbParticle[] {
  const arr: OrbParticle[] = [];
  for (let i = 0; i < count; i++) {
    arr.push({
      angle: (Math.PI * 2 * i) / count + (i % 5) * 0.13,
      radiusRatio: 0.86 + (i % 7) * 0.068,
      speed: (i % 2 === 0 ? 1 : -1) * (0.22 + (i % 6) * 0.09),
      tilt: ((i % 9) - 4) * 0.22,
      size: 1.15 + (i % 4) * 0.55,
      alpha: 0.35 + (i % 5) * 0.13,
      phase: i * 0.85,
    });
  }
  return arr;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function NehaOrbCanvas({
  state,
  audioLevel = 0,
  size = 320,
  label = 'NEHA',
}: NehaOrbCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<OrbState>(state);
  const audioRef = useRef<number>(audioLevel);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    audioRef.current = Math.max(0, Math.min(1, audioLevel));
  }, [audioLevel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const particles = createParticles(44);
    const current: PaletteConfig = { ...STATE_PALETTES[stateRef.current] };
    let smoothAudio = 0;
    let time = 0;
    let lastTs = performance.now();
    let rafId = 0;

    const renderFrame = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const displaySize = canvas.clientWidth || size;
      const targetW = Math.round(displaySize * dpr);
      const targetH = Math.round(displaySize * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, displaySize, displaySize);

      const target = STATE_PALETTES[stateRef.current];
      const blend = 1 - Math.exp(-dt * 4.5);
      current.coreR = lerp(current.coreR, target.coreR, blend);
      current.coreG = lerp(current.coreG, target.coreG, blend);
      current.coreB = lerp(current.coreB, target.coreB, blend);
      current.midR = lerp(current.midR, target.midR, blend);
      current.midG = lerp(current.midG, target.midG, blend);
      current.midB = lerp(current.midB, target.midB, blend);
      current.edgeR = lerp(current.edgeR, target.edgeR, blend);
      current.edgeG = lerp(current.edgeG, target.edgeG, blend);
      current.edgeB = lerp(current.edgeB, target.edgeB, blend);
      current.speedMult = lerp(current.speedMult, target.speedMult, blend);
      current.waveAmp = lerp(current.waveAmp, target.waveAmp, blend);
      current.pulseSpeed = lerp(current.pulseSpeed, target.pulseSpeed, blend);

      smoothAudio = lerp(smoothAudio, audioRef.current, 1 - Math.exp(-dt * 12));

      if (!prefersReducedMotion) {
        time += dt * current.speedMult;
      }

      const cx = displaySize / 2;
      const cy = displaySize / 2;
      const baseR = displaySize * 0.285;
      const breath = prefersReducedMotion
        ? 0
        : Math.sin(time * current.pulseSpeed * 1.4) * 0.024;
      const speakWave =
        stateRef.current === 'speaking' && !prefersReducedMotion
          ? (Math.sin(time * 7.2) * 0.5 + 0.5) * 0.045 +
            (Math.sin(time * 11.4) * 0.5 + 0.5) * 0.02
          : 0;
      const energyBoost = smoothAudio * 0.1 + speakWave;
      const orbR = baseR * (1 + breath + energyBoost * 0.5);

      const coreRgb = `${Math.round(current.coreR)}, ${Math.round(current.coreG)}, ${Math.round(current.coreB)}`;
      const midRgb = `${Math.round(current.midR)}, ${Math.round(current.midG)}, ${Math.round(current.midB)}`;
      const edgeRgb = `${Math.round(current.edgeR)}, ${Math.round(current.edgeG)}, ${Math.round(current.edgeB)}`;

      // 1. Ambient outer holographic glow
      const ambient = ctx.createRadialGradient(cx, cy, orbR * 0.5, cx, cy, orbR * 1.78);
      ambient.addColorStop(0, `rgba(${midRgb}, ${0.24 + energyBoost * 0.4})`);
      ambient.addColorStop(0.5, `rgba(${edgeRgb}, ${0.12 + energyBoost * 0.15})`);
      ambient.addColorStop(1, 'rgba(6, 10, 18, 0)');
      ctx.fillStyle = ambient;
      ctx.beginPath();
      ctx.arc(cx, cy, orbR * 1.78, 0, Math.PI * 2);
      ctx.fill();

      // 2. Expanding radar/ripple rings
      const ringCount = stateRef.current === 'listening' || stateRef.current === 'speaking' ? 3 : 2;
      for (let i = 0; i < ringCount; i++) {
        const progress = prefersReducedMotion ? i / ringCount : (time * 0.42 + i / ringCount) % 1;
        const rr = orbR * (1.02 + progress * (0.58 + energyBoost));
        const alpha = (1 - progress) * (0.28 + energyBoost * 0.35);
        ctx.strokeStyle = `rgba(${coreRgb}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.arc(cx, cy, rr, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 3. Harmonic moving circular waveform rings
      const waveLayers = 3;
      for (let layer = 0; layer < waveLayers; layer++) {
        const layerOffset = layer * 0.055;
        const freq = 5 + layer * 2;
        const amp = orbR * (current.waveAmp + energyBoost * 0.12) * (1 - layer * 0.18);
        const phaseShift = time * (1.4 + layer * 0.55) * (layer % 2 === 0 ? 1 : -1);

        ctx.beginPath();
        const steps = 110;
        for (let s = 0; s <= steps; s++) {
          const a = (s / steps) * Math.PI * 2;
          const harmonic =
            Math.sin(a * freq + phaseShift) * 0.6 +
            Math.cos(a * (freq - 2) - phaseShift * 0.8) * 0.4;
          const r = orbR * (1.09 + layerOffset) + harmonic * amp;
          const x = cx + Math.cos(a) * r;
          const y = cy + Math.sin(a) * r;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = `rgba(${layer === 0 ? coreRgb : midRgb}, ${0.52 - layer * 0.14})`;
        ctx.lineWidth = layer === 0 ? 1.8 : 1.15;
        ctx.stroke();
      }

      // 4. Thinking / active segmented orbital arcs
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(time * (stateRef.current === 'thinking' ? 1.35 : 0.25));
      ctx.strokeStyle = `rgba(${coreRgb}, ${stateRef.current === 'thinking' ? 0.72 : 0.28})`;
      ctx.lineWidth = stateRef.current === 'thinking' ? 2.4 : 1.2;
      ctx.lineCap = 'round';
      for (let k = 0; k < 3; k++) {
        const start = k * ((Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.arc(0, 0, orbR * 1.24, start, start + (stateRef.current === 'thinking' ? 1.05 : 0.58));
        ctx.stroke();
      }
      ctx.rotate(-time * (stateRef.current === 'thinking' ? 2.2 : 0.48));
      ctx.strokeStyle = `rgba(${midRgb}, ${stateRef.current === 'thinking' ? 0.48 : 0.2})`;
      ctx.lineWidth = 1.25;
      for (let k = 0; k < 2; k++) {
        const start = k * Math.PI + 0.4;
        ctx.beginPath();
        ctx.arc(0, 0, orbR * 1.36, start, start + 0.85);
        ctx.stroke();
      }
      ctx.restore();

      // 5. Spherical holographic body
      const sphere = ctx.createRadialGradient(
        cx - orbR * 0.22,
        cy - orbR * 0.24,
        orbR * 0.08,
        cx,
        cy,
        orbR
      );
      sphere.addColorStop(0, `rgba(${coreRgb}, 0.94)`);
      sphere.addColorStop(0.28, `rgba(${midRgb}, 0.72)`);
      sphere.addColorStop(0.68, `rgba(${edgeRgb}, 0.52)`);
      sphere.addColorStop(1, `rgba(7, 17, 38, 0.9)`);

      ctx.fillStyle = sphere;
      ctx.beginPath();
      ctx.arc(cx, cy, orbR, 0, Math.PI * 2);
      ctx.fill();

      // Subtle holographic inner dark lens so NEHA text stays ultra-legible
      const coreLens = ctx.createRadialGradient(cx, cy, 0, cx, cy, orbR * 0.78);
      coreLens.addColorStop(0, 'rgba(6, 16, 36, 0.48)');
      coreLens.addColorStop(0.62, 'rgba(6, 18, 42, 0.16)');
      coreLens.addColorStop(1, 'rgba(6, 18, 42, 0)');
      ctx.fillStyle = coreLens;
      ctx.beginPath();
      ctx.arc(cx, cy, orbR * 0.78, 0, Math.PI * 2);
      ctx.fill();

      // Crisp specular rim highlight
      const rimGrad = ctx.createLinearGradient(cx - orbR, cy - orbR, cx + orbR, cy + orbR);
      rimGrad.addColorStop(0, `rgba(224, 242, 254, 0.82)`);
      rimGrad.addColorStop(0.5, `rgba(${midRgb}, 0.35)`);
      rimGrad.addColorStop(1, `rgba(${coreRgb}, 0.65)`);
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(cx, cy, orbR, 0, Math.PI * 2);
      ctx.stroke();

      // Inner equatorial hairline arcs
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, orbR - 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.strokeStyle = `rgba(${coreRgb}, 0.18)`;
      ctx.lineWidth = 1;
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        ctx.ellipse(
          cx,
          cy + Math.sin(time * 0.9 + i * 2.1) * orbR * 0.16,
          orbR * 0.94,
          orbR * (0.28 + i * 0.14),
          Math.sin(time * 0.45 + i) * 0.32,
          0,
          Math.PI * 2
        );
        ctx.stroke();
      }
      ctx.restore();

      // 6. Floating orbital particles
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const angle = p.angle + time * p.speed;
        const rOrbit = orbR * (p.radiusRatio + Math.sin(time * 1.1 + p.phase) * 0.05 + energyBoost * 0.18);
        const px = cx + Math.cos(angle) * rOrbit;
        const py = cy + Math.sin(angle) * rOrbit * (0.72 + Math.abs(Math.sin(p.tilt)) * 0.38);
        const depthFade = 0.45 + 0.55 * ((Math.sin(angle) + 1) / 2);
        const alpha = Math.min(1, p.alpha * depthFade + energyBoost * 0.25);

        ctx.fillStyle = `rgba(${i % 3 === 0 ? '224, 242, 254' : coreRgb}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, p.size * (0.8 + energyBoost * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }

      // 7. Stylish "NEHA" lettering centered inside the orb
      const fontSize = Math.max(18, Math.round(orbR * 0.33));
      ctx.save();
      ctx.font = `600 ${fontSize}px "Outfit", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = `rgba(${coreRgb}, 0.85)`;
      ctx.shadowBlur = 18 + energyBoost * 18;
      ctx.fillStyle = '#F0F9FF';

      // Draw slightly tracked lettering manually for crisp futuristic balance
      const chars = label.split('');
      const tracking = fontSize * 0.2;
      const widths = chars.map((ch) => ctx.measureText(ch).width);
      const totalWidth = widths.reduce((sum, w) => sum + w, 0) + tracking * Math.max(0, chars.length - 1);
      let cursorX = cx - totalWidth / 2;
      for (let i = 0; i < chars.length; i++) {
        ctx.fillText(chars[i], cursorX + widths[i] / 2, cy);
        cursorX += widths[i] + tracking;
      }
      ctx.restore();

      if (!prefersReducedMotion) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [size, label]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      className="block max-w-full aspect-square select-none pointer-events-none"
      aria-label={`${label} animated voice orb, currently ${state}`}
      role="img"
    />
  );
}
