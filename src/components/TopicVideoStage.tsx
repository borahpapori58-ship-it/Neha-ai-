import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { TopicScene } from '../utils/topicExplainStore';

export interface TopicVideoStageHandle {
  exportWebm: (scenes: TopicScene[], topic: string, quality: '720p' | '480p', onProgress?: (pct: number) => void) => Promise<Blob>;
}

interface TopicVideoStageProps {
  topic: string;
  scene: TopicScene | undefined;
  sceneProgress: number; // 0..1
  totalScenes: number;
  showSubtitles: boolean;
  isPlaying: boolean;
  quality: '720p' | '480p';
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = (text || '').split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function renderSceneFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  topic: string,
  scene: TopicScene,
  progress: number,
  totalScenes: number,
  showSubtitles: boolean
) {
  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#06081a');
  bg.addColorStop(0.5, '#0e1638');
  bg.addColorStop(1, '#1a0c35');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient glow
  const glow1 = ctx.createRadialGradient(width * 0.18, height * 0.25, 10, width * 0.18, height * 0.25, width * 0.45);
  glow1.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
  glow1.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, width, height);

  const glow2 = ctx.createRadialGradient(width * 0.82, height * 0.72, 10, width * 0.82, height * 0.72, width * 0.42);
  glow2.addColorStop(0, 'rgba(217, 70, 239, 0.22)');
  glow2.addColorStop(1, 'rgba(217, 70, 239, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  // Subtle grid lines
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.06)';
  ctx.lineWidth = 1;
  const step = Math.round(width / 20);
  for (let x = 0; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  const s = width / 1280;

  // Top Header Strip
  ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
  drawRoundedRect(ctx, 44 * s, 28 * s, 230 * s, 38 * s, 19 * s);
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 1.5 * s;
  ctx.stroke();

  ctx.fillStyle = '#67e8f9';
  ctx.font = `700 ${18 * s}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`NEHA AI · SCENE ${scene.index + 1}/${totalScenes}`, 62 * s, 47 * s);

  ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
  ctx.font = `600 ${18 * s}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'right';
  ctx.fillText(topic.slice(0, 44), width - 44 * s, 47 * s);

  // Scene Title
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${40 * s}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(scene.title.slice(0, 46), 44 * s, 108 * s);

  // Highlight Keyword Chips
  let chipX = 44 * s;
  const chipY = 148 * s;
  ctx.font = `600 ${16 * s}px system-ui, -apple-system, sans-serif`;
  for (const kw of (scene.highlightWords || []).slice(0, 4)) {
    const label = `# ${kw}`;
    const cw = ctx.measureText(label).width + 26 * s;
    ctx.fillStyle = 'rgba(217, 70, 239, 0.22)';
    drawRoundedRect(ctx, chipX, chipY - 14 * s, cw, 30 * s, 14 * s);
    ctx.fill();
    ctx.strokeStyle = 'rgba(232, 121, 249, 0.5)';
    ctx.stroke();
    ctx.fillStyle = '#f5d0fe';
    ctx.fillText(label, chipX + 13 * s, chipY + 1 * s);
    chipX += cw + 12 * s;
  }

  // Animated Diagram Area
  const nodes = (scene.nodes && scene.nodes.length > 0 ? scene.nodes : [scene.title]).slice(0, 5);
  const centerX = width / 2;
  const areaTop = 195 * s;
  const areaH = 365 * s;
  const areaMidY = areaTop + areaH / 2;
  const revealCount = Math.max(1, Math.min(nodes.length, Math.ceil(progress * (nodes.length + 0.6))));

  const accentPalette = ['#38bdf8', '#a855f7', '#22d3ee', '#f472b6', '#34d399'];

  if (scene.diagramType === 'flow_steps' || scene.diagramType === 'timeline') {
    const n = nodes.length;
    const gap = 24 * s;
    const boxW = Math.min(220 * s, (width - 120 * s - gap * (n - 1)) / n);
    const totalW = boxW * n + gap * (n - 1);
    const startX = (width - totalW) / 2;

    nodes.forEach((label, idx) => {
      const alpha = idx < revealCount ? 1 : 0.22;
      ctx.globalAlpha = alpha;
      const x = startX + idx * (boxW + gap);
      const bob = idx === revealCount - 1 ? Math.sin(progress * Math.PI * 6) * 6 * s : 0;
      const y = areaMidY - 82 * s + bob;

      ctx.fillStyle = 'rgba(15, 23, 56, 0.9)';
      drawRoundedRect(ctx, x, y, boxW, 165 * s, 20 * s);
      ctx.fill();
      ctx.strokeStyle = accentPalette[idx % accentPalette.length];
      ctx.lineWidth = (idx === revealCount - 1 ? 3.5 : 2) * s;
      ctx.stroke();

      ctx.fillStyle = accentPalette[idx % accentPalette.length];
      ctx.font = `800 ${20 * s}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(`STEP ${idx + 1}`, x + boxW / 2, y + 36 * s);

      ctx.fillStyle = '#f8fafc';
      ctx.font = `600 ${19 * s}px system-ui, sans-serif`;
      const lines = wrapText(ctx, label, boxW - 26 * s).slice(0, 3);
      lines.forEach((ln, li) => ctx.fillText(ln, x + boxW / 2, y + (82 + li * 26) * s));

      if (idx < n - 1) {
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 3 * s;
        ctx.beginPath();
        ctx.moveTo(x + boxW + 4 * s, areaMidY);
        ctx.lineTo(x + boxW + gap - 4 * s, areaMidY);
        ctx.stroke();
      }
    });
    ctx.globalAlpha = 1;
  } else if (scene.diagramType === 'cycle') {
    const r = 135 * s;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 4 * s;
    ctx.beginPath();
    ctx.arc(centerX, areaMidY, r, 0, Math.PI * 2);
    ctx.stroke();

    // Animated ring progress
    ctx.strokeStyle = '#e879f9';
    ctx.lineWidth = 5 * s;
    ctx.beginPath();
    ctx.arc(centerX, areaMidY, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.stroke();

    nodes.forEach((label, idx) => {
      const ang = -Math.PI / 2 + (idx / nodes.length) * Math.PI * 2;
      const nx = centerX + Math.cos(ang) * r;
      const ny = areaMidY + Math.sin(ang) * r;
      ctx.globalAlpha = idx < revealCount ? 1 : 0.28;
      ctx.fillStyle = '#0f1738';
      drawRoundedRect(ctx, nx - 115 * s, ny - 36 * s, 230 * s, 72 * s, 16 * s);
      ctx.fill();
      ctx.strokeStyle = accentPalette[idx % accentPalette.length];
      ctx.lineWidth = 2.5 * s;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `600 ${17 * s}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      const lines = wrapText(ctx, label, 204 * s).slice(0, 2);
      lines.forEach((ln, li) => ctx.fillText(ln, nx, ny - (lines.length === 2 ? 9 : 0) * s + li * 22 * s));
    });
    ctx.globalAlpha = 1;
  } else if (scene.diagramType === 'chart_bars') {
    const barW = 135 * s;
    const gap = 36 * s;
    const totalW = nodes.length * barW + (nodes.length - 1) * gap;
    const startX = (width - totalW) / 2;
    const baseY = areaTop + areaH - 58 * s;

    nodes.forEach((label, idx) => {
      const targetH = (95 + ((idx * 57 + 35) % 165)) * s;
      const h = targetH * Math.min(1, progress * 1.4);
      const x = startX + idx * (barW + gap);
      const grad = ctx.createLinearGradient(0, baseY - h, 0, baseY);
      grad.addColorStop(0, accentPalette[idx % accentPalette.length]);
      grad.addColorStop(1, 'rgba(30, 41, 90, 0.7)');
      ctx.fillStyle = grad;
      drawRoundedRect(ctx, x, baseY - h, barW, h, 14 * s);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.font = `600 ${16 * s}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      const lines = wrapText(ctx, label, barW + 18 * s).slice(0, 2);
      lines.forEach((ln, li) => ctx.fillText(ln, x + barW / 2, baseY + (22 + li * 20) * s));
    });
  } else {
    // Concept map / comparison / formula card
    const cx = centerX;
    const cy = areaMidY;
    ctx.fillStyle = 'rgba(139, 92, 246, 0.25)';
    drawRoundedRect(ctx, cx - 180 * s, cy - 52 * s, 360 * s, 104 * s, 26 * s);
    ctx.fill();
    ctx.strokeStyle = '#e879f9';
    ctx.lineWidth = 3 * s;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${24 * s}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    wrapText(ctx, scene.title, 330 * s).slice(0, 2).forEach((ln, li, arr) => {
      ctx.fillText(ln, cx, cy - (arr.length - 1) * 14 * s + li * 28 * s);
    });

    const positions = [
      [cx - 380 * s, cy - 95 * s],
      [cx + 380 * s, cy - 95 * s],
      [cx - 380 * s, cy + 95 * s],
      [cx + 380 * s, cy + 95 * s],
      [cx, cy + 145 * s],
    ];
    nodes.forEach((label, idx) => {
      const [px, py] = positions[idx % positions.length];
      ctx.globalAlpha = idx < revealCount ? 1 : 0.22;
      ctx.strokeStyle = accentPalette[idx % accentPalette.length];
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(px, py);
      ctx.stroke();

      ctx.fillStyle = 'rgba(10, 17, 45, 0.92)';
      drawRoundedRect(ctx, px - 145 * s, py - 42 * s, 290 * s, 84 * s, 18 * s);
      ctx.fill();
      ctx.strokeStyle = accentPalette[idx % accentPalette.length];
      ctx.lineWidth = 2.5 * s;
      ctx.stroke();
      ctx.fillStyle = '#f1f5f9';
      ctx.font = `600 ${18 * s}px system-ui, sans-serif`;
      wrapText(ctx, label, 260 * s).slice(0, 2).forEach((ln, li, arr) => {
        ctx.fillText(ln, px, py - (arr.length - 1) * 11 * s + li * 23 * s);
      });
    });
    ctx.globalAlpha = 1;
  }

  // Bottom Captions Strip
  if (showSubtitles && scene.caption) {
    ctx.fillStyle = 'rgba(3, 6, 20, 0.86)';
    drawRoundedRect(ctx, 64 * s, height - 122 * s, width - 128 * s, 80 * s, 18 * s);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
    ctx.lineWidth = 1.5 * s;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = `600 ${24 * s}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    wrapText(ctx, scene.caption, width - 180 * s)
      .slice(0, 2)
      .forEach((ln, li, arr) => {
        ctx.fillText(ln, width / 2, height - 82 * s - (arr.length - 1) * 15 * s + li * 30 * s);
      });
  }

  // Progress bar at bottom
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(0, height - 8 * s, width, 8 * s);
  const grad = ctx.createLinearGradient(0, 0, width, 0);
  grad.addColorStop(0, '#22d3ee');
  grad.addColorStop(1, '#e879f9');
  ctx.fillStyle = grad;
  ctx.fillRect(0, height - 8 * s, width * Math.max(0.02, Math.min(1, progress)), 8 * s);
}

export const TopicVideoStage = forwardRef<TopicVideoStageHandle, TopicVideoStageProps>(
  function TopicVideoStage({ topic, scene, sceneProgress, totalScenes, showSubtitles, quality }, ref) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const width = quality === '720p' ? 1280 : 854;
    const height = quality === '720p' ? 720 : 480;

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas || !scene) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      renderSceneFrame(ctx, width, height, topic, scene, sceneProgress, totalScenes, showSubtitles);
    }, [topic, scene, sceneProgress, totalScenes, showSubtitles, width, height]);

    useImperativeHandle(ref, () => ({
      exportWebm: async (scenes, t, q, onProgress) => {
        const w = q === '720p' ? 1280 : 854;
        const h = q === '720p' ? 720 : 480;
        const off = document.createElement('canvas');
        off.width = w;
        off.height = h;
        const ctx = off.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable');

        const stream = off.captureStream(24);
        const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
          ? 'video/webm;codecs=vp9'
          : 'video/webm';
        const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };

        const done = new Promise<Blob>((resolve, reject) => {
          recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
          recorder.onerror = () => reject(new Error('Video recording failed.'));
        });

        recorder.start();
        const fps = 12;
        const secPerScene = 4; // compact export (~20s total for 5 scenes)
        const totalFrames = scenes.length * secPerScene * fps;
        let frame = 0;

        for (let si = 0; si < scenes.length; si++) {
          const sc = scenes[si];
          for (let f = 0; f < secPerScene * fps; f++) {
            const p = f / (secPerScene * fps);
            renderSceneFrame(ctx, w, h, t, sc, p, scenes.length, true);
            frame++;
            onProgress?.(Math.round((frame / totalFrames) * 100));
            await new Promise((r) => setTimeout(r, 1000 / fps));
          }
        }
        recorder.stop();
        return done;
      },
    }));

    return (
      <div className="relative w-full overflow-hidden rounded-2xl border border-sky-400/35 bg-[#06081a] shadow-[0_12px_40px_rgba(0,0,0,0.65)]">
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          className="block aspect-video w-full"
        />
      </div>
    );
  }
);
