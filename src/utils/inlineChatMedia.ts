import {
  callNativeEnhancePrompt,
  callNativeGenerateImage,
  callNativeGenerateVideo,
  callNativeSuggestEdit,
  isNativeAndroid,
} from './nativeBridge';
import { saveMediaItem } from './mediaLibrary';
import { makeId } from './storage';
import type { FileAttachmentPayload, MediaLibraryCategory } from '../types';

export type InlineChatMediaTask =
  | 'prompt_write'
  | 'image_gen'
  | 'video_gen'
  | 'image_edit'
  | 'video_edit';

export interface InlineChatMediaResult {
  replyText: string;
  mediaPreview?: {
    kind: 'image' | 'video';
    dataUrl: string;
    title: string;
  };
  openStudioSection?: 'image_gen' | 'image_edit' | 'video_gen' | 'video_edit' | 'library';
  tone?: 'normal' | 'excited' | 'sad';
}

const FILTER_CSS_MAP: Record<string, string> = {
  none: '',
  cinematic: 'contrast(118%) saturate(92%) sepia(14%)',
  vintage: 'sepia(42%) contrast(106%) brightness(102%) saturate(85%)',
  bw: 'grayscale(100%) contrast(120%)',
  vivid: 'saturate(145%) contrast(112%) brightness(104%)',
  sunset: 'sepia(28%) saturate(148%) hue-rotate(-14deg) brightness(104%)',
  neon: 'saturate(175%) contrast(126%) hue-rotate(16deg)',
};

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length >= maxLines - 1) break;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Natural-language intent detector for Prompt Writing, Image/Video Generation, and Editing
 * inside NEHA AI's main interface chat (works in English, Hindi, Hinglish, Assamese, Bengali).
 */
export function detectInlineChatMediaIntent(
  rawText: string,
  attachment?: FileAttachmentPayload,
  explicitTask?: InlineChatMediaTask
): InlineChatMediaTask | null {
  if (explicitTask) return explicitTask;
  const text = rawText.trim().toLowerCase();
  if (!text) return null;

  const hasImage = Boolean(attachment?.mimeType?.startsWith('image/') && attachment.base64Data);
  const hasVideo = Boolean(attachment?.mimeType?.startsWith('video/'));

  // 1. Prompt writing / enhancing
  if (
    /\b(write|create|generate|make|give|likh|likho|banao|enhance|improve|polish)\b.{0,28}\b(prompt|prompts|storyboard|script)\b/i.test(text) ||
    /\b(prompt|prompts)\s+(for|of|likho|likh|banao|write|create|enhance|improve)/i.test(text) ||
    /(प्रॉम्प्ट|প্ৰম্প্ট)/.test(rawText)
  ) {
    return 'prompt_write';
  }

  // 2. Editing an attached image or explicit photo edit request
  if (
    hasImage &&
    /\b(edit|filter|bright|brightness|contrast|saturat|blur|cinematic|vintage|neon|sunset|black\s*and\s*white|b&w|bw|grayscale|retouch|enhance|color\s*grade|look|warm|cool|dramatic|glow|crop|banado|banao|karo|kardo|kar\s*do)\b/i.test(text)
  ) {
    // Exclude pure analysis questions like "describe this photo"
    if (!/\b(describe|explain|analyze|analyse|what is|read|ocr|who is|tell me about|kya hai|batao)\b/i.test(text)) {
      return 'image_edit';
    }
  }

  if (hasVideo && /\b(edit|trim|cut|filter|speed|slow\s*mo|caption|enhance|cinematic|vintage|neon)\b/i.test(text)) {
    return 'video_edit';
  }

  // 3. Explicit AI Image Generation (Hindi / Hinglish / English / Assamese / Bengali)
  if (
    /\b(generate|create|make|draw|paint|design|render)\s+(a\s+|an\s+|me\s+a\s+|my\s+)?(image|photo|picture|pic|wallpaper|poster|art|artwork|portrait|avatar|logo|illustration)\b/i.test(text) ||
    /\b(image|photo|picture|pic|wallpaper|poster|art|logo)\s+(generate|banao|bana\s*do|banado|create|draw)\b/i.test(text) ||
    /\b(tasveer|chitra|chobi)\s+(banao|bana\s*do|banado|generate|aako)\b/i.test(text) ||
    /(फोटो\s*बनाओ|इमेज\s*बनाओ|तस्वीर\s*बनाओ|ছবি\s*বানাও|ছবি\s*আঁকা)/.test(rawText)
  ) {
    return 'image_gen';
  }

  // 4. Explicit AI Video Generation
  if (
    /\b(generate|create|make|render)\s+(a\s+|an\s+|me\s+a\s+)?(video|reel|short|clip|animation|movie)\b/i.test(text) ||
    /\b(video|reel|short|clip|animation)\s+(generate|banao|bana\s*do|banado|create)\b/i.test(text) ||
    /(वीडियो\s*बनाओ|ভিডিও\s*বানাও|ভিডিঅ['’]?\s*বনাও)/.test(rawText)
  ) {
    return 'video_gen';
  }

  return null;
}

async function saveGeneratedToLibrary(params: {
  title: string;
  category: MediaLibraryCategory;
  mimeType: string;
  dataUrl: string;
  originalDataUrl?: string;
  prompt?: string;
  provider: string;
}): Promise<void> {
  try {
    await saveMediaItem({
      id: makeId('med'),
      title: params.title.slice(0, 60) || 'NEHA Creation',
      category: params.category,
      mimeType: params.mimeType,
      dataUrl: params.dataUrl,
      originalDataUrl: params.originalDataUrl,
      prompt: params.prompt,
      provider: params.provider,
      createdAt: Date.now(),
    });
  } catch {
    // Non-fatal if storage is full
  }
}

/**
 * Renders a real high-resolution styled PNG poster card locally when cloud AI image generation
 * requires a billed Gemini key (so users ALWAYS get a real downloadable image on free tier too!).
 */
function renderOfflinePosterPng(prompt: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Deep cosmic gradient backdrop
  const grad = ctx.createLinearGradient(0, 0, 1024, 1024);
  grad.addColorStop(0, '#0b0a2a');
  grad.addColorStop(0.45, '#3b0764');
  grad.addColorStop(0.78, '#1e3a8a');
  grad.addColorStop(1, '#083344');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Soft glowing bokeh orbs
  const orbs = [
    { x: 240, y: 260, r: 290, c: 'rgba(232,121,249,0.28)' },
    { x: 780, y: 310, r: 260, c: 'rgba(34,211,238,0.28)' },
    { x: 520, y: 760, r: 320, c: 'rgba(129,140,248,0.25)' },
  ];
  for (const o of orbs) {
    const rg = ctx.createRadialGradient(o.x, o.y, 10, o.x, o.y, o.r);
    rg.addColorStop(0, o.c);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Border frame
  ctx.strokeStyle = 'rgba(165, 243, 252, 0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 48, 928, 928);

  // Brand tag
  ctx.fillStyle = '#67e8f9';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NEHA AI CREATIVE POSTER', 512, 165);

  // Title
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 54px system-ui, sans-serif';
  const titleLines = wrapCanvasText(ctx, prompt, 800, 4);
  const startY = 440 - (titleLines.length * 64) / 2;
  titleLines.forEach((ln, idx) => {
    ctx.fillText(ln, 512, startY + idx * 68);
  });

  // Footer
  ctx.fillStyle = 'rgba(245, 208, 254, 0.85)';
  ctx.font = '500 24px system-ui, sans-serif';
  ctx.fillText('Generated locally in Free Mode — download or open Studio to customize', 512, 910);

  return canvas.toDataURL('image/png');
}

/**
 * Applies real pixel edits (brightness, contrast, saturation, blur, cinematic/vintage/neon/bw filters)
 * directly on an HTML5 Canvas and returns the edited PNG Data URL.
 */
function applyCanvasFilterToBase64(
  base64Data: string,
  mimeType: string,
  opts: { brightness: number; contrast: number; saturation: number; blur: number; filter: string }
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas unavailable'));
        return;
      }
      const presetCss = FILTER_CSS_MAP[opts.filter] || '';
      ctx.filter = `brightness(${opts.brightness}%) contrast(${opts.contrast}%) saturate(${opts.saturation}%) blur(${opts.blur}px) ${presetCss}`.trim();
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Could not decode attached image for editing.'));
    img.src = `data:${mimeType || 'image/jpeg'};base64,${base64Data}`;
  });
}

/**
 * Renders a real short animated WebM motion video clip (Ken Burns zoom on attached photo or neon scene card)
 * directly inside the browser/WebView when cloud AI video requires a billed Gemini key.
 */
async function renderOfflineMotionWebm(
  prompt: string,
  attachment?: FileAttachmentPayload
): Promise<string | null> {
  if (typeof MediaRecorder === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 406;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof canvas.captureStream !== 'function') return null;

  let img: HTMLImageElement | null = null;
  if (attachment?.mimeType?.startsWith('image/') && attachment.base64Data) {
    img = await new Promise<HTMLImageElement | null>((resolve) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => resolve(null);
      el.src = `data:${attachment.mimeType};base64,${attachment.base64Data}`;
    });
  }

  const mimeCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
  if (!mimeType) return null;

  const stream = canvas.captureStream(24);
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const durationMs = 3000;
  const start = performance.now();

  return await new Promise<string | null>((resolve) => {
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: mimeType });
      if (blob.size < 400) {
        resolve(null);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    };
    recorder.onerror = () => {
      stream.getTracks().forEach((t) => t.stop());
      resolve(null);
    };

    recorder.start();
    const lines = wrapCanvasText(ctx, prompt, 600, 3);

    const draw = () => {
      const elapsed = performance.now() - start;
      const p = Math.min(1, elapsed / durationMs);

      if (img) {
        const zoom = 1 + p * 0.14;
        const dw = canvas.width * zoom;
        const dh = canvas.height * zoom;
        ctx.drawImage(img, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
        ctx.fillStyle = 'rgba(5, 6, 20, 0.36)';
        ctx.fillRect(0, canvas.height - 96, canvas.width, 96);
      } else {
        const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
        grad.addColorStop(0, `hsl(${265 + p * 35}, 70%, 14%)`);
        grad.addColorStop(0.5, `hsl(${295 - p * 40}, 65%, 24%)`);
        grad.addColorStop(1, `hsl(${195 + p * 25}, 75%, 18%)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const ox = 200 + Math.sin(p * Math.PI * 2) * 140;
        const oy = 180 + Math.cos(p * Math.PI * 2) * 60;
        const rg = ctx.createRadialGradient(ox, oy, 10, ox, oy, 220);
        rg.addColorStop(0, 'rgba(232, 121, 249, 0.45)');
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 26px system-ui, sans-serif';
      const baseY = img ? canvas.height - 54 : 185;
      lines.forEach((ln, idx) => {
        ctx.fillText(ln, canvas.width / 2, baseY + idx * 32);
      });

      if (!img) {
        ctx.fillStyle = 'rgba(165, 243, 252, 0.9)';
        ctx.font = '600 15px system-ui, sans-serif';
        ctx.fillText('NEHA AI Motion Preview', canvas.width / 2, 355);
      }

      if (elapsed < durationMs) {
        window.requestAnimationFrame(draw);
      } else {
        try {
          recorder.stop();
        } catch {
          resolve(null);
        }
      }
    };
    draw();
  });
}

export async function runInlineChatMediaTask(params: {
  task: InlineChatMediaTask;
  prompt: string;
  attachment?: FileAttachmentPayload;
  language?: string;
}): Promise<InlineChatMediaResult> {
  const { task, prompt, attachment, language } = params;

  // 1. PROMPT WRITE / ENHANCE (works on free key in BOTH Web Preview and APK!)
  if (task === 'prompt_write') {
    const mode: 'image' | 'video' = /\b(video|reel|clip|short|movie|animation|scene|storyboard)\b/i.test(prompt)
      ? 'video'
      : 'image';
    let enhanced = '';
    if (isNativeAndroid()) {
      const r = await callNativeEnhancePrompt({ prompt, mode, language });
      if (r.ok && r.enhancedPrompt) enhanced = r.enhancedPrompt;
    } else {
      const resp = await fetch('/api/media/enhance-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, mode, language }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { enhancedPrompt?: string };
        enhanced = json.enhancedPrompt || '';
      }
    }
    if (!enhanced) {
      return {
        replyText:
          'Prompt enhancer is temporarily unavailable right now. Please make sure your single Gemini API key is configured and internet is online.',
        tone: 'sad',
      };
    }
    await saveGeneratedToLibrary({
      title: `Prompt: ${prompt}`,
      category: 'prompt',
      mimeType: 'text/plain',
      dataUrl: enhanced,
      prompt,
      provider: 'Gemini Prompt Writer',
    });
    return {
      replyText: `Here is your ready-to-use ${mode} prompt:\n\n${enhanced}`,
      openStudioSection: mode === 'video' ? 'video_gen' : 'image_gen',
      tone: 'excited',
    };
  }

  // 2. IMAGE EDIT (real AI suggest-edit + real pixel Canvas edit right in main chat!)
  if (task === 'image_edit') {
    if (!attachment?.base64Data || !attachment.mimeType.startsWith('image/')) {
      return {
        replyText:
          'Please attach a photo using the + button first, then tell me how you want to edit it (e.g. "make it cinematic", "vintage look", "brighter", "black & white", or "neon glow").',
        openStudioSection: 'image_edit',
        tone: 'normal',
      };
    }

    let look = {
      brightness: 108,
      contrast: 112,
      saturation: 115,
      blur: 0,
      filter: 'cinematic',
      summary: 'Applied cinematic enhancement.',
    };

    try {
      if (isNativeAndroid()) {
        const r = await callNativeSuggestEdit({
          imageBase64: attachment.base64Data,
          mimeType: attachment.mimeType,
          instruction: prompt,
        });
        if (r.ok) {
          look = {
            brightness: r.brightness ?? 100,
            contrast: r.contrast ?? 100,
            saturation: r.saturation ?? 100,
            blur: r.blur ?? 0,
            filter: r.filter || 'none',
            summary: r.summary || look.summary,
          };
        }
      } else {
        const resp = await fetch('/api/media/suggest-edit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: attachment.base64Data,
            mimeType: attachment.mimeType,
            instruction: prompt,
          }),
        });
        if (resp.ok) {
          const json = (await resp.json()) as Partial<typeof look>;
          look = {
            brightness: json.brightness ?? 100,
            contrast: json.contrast ?? 100,
            saturation: json.saturation ?? 100,
            blur: json.blur ?? 0,
            filter: json.filter || 'none',
            summary: json.summary || look.summary,
          };
        }
      }
    } catch {
      // Fallback to keyword preset if offline
      const low = prompt.toLowerCase();
      if (low.includes('b&w') || low.includes('black') || low.includes('gray')) look = { ...look, filter: 'bw', saturation: 0, summary: 'Applied Black & White look.' };
      else if (low.includes('vintage') || low.includes('retro')) look = { ...look, filter: 'vintage', summary: 'Applied Vintage warm look.' };
      else if (low.includes('neon') || low.includes('cyber')) look = { ...look, filter: 'neon', summary: 'Applied Neon glow look.' };
      else if (low.includes('sunset') || low.includes('warm')) look = { ...look, filter: 'sunset', summary: 'Applied Sunset warm look.' };
      else if (low.includes('bright')) look = { ...look, brightness: 128, filter: 'vivid', summary: 'Brightened and enhanced photo.' };
    }

    const editedDataUrl = await applyCanvasFilterToBase64(attachment.base64Data, attachment.mimeType, look);
    const originalDataUrl = `data:${attachment.mimeType};base64,${attachment.base64Data}`;
    await saveGeneratedToLibrary({
      title: `Edited: ${attachment.name}`,
      category: 'edited_image',
      mimeType: 'image/png',
      dataUrl: editedDataUrl,
      originalDataUrl,
      prompt,
      provider: 'NEHA Inline Photo Editor',
    });

    return {
      replyText: `Done! I edited your photo right here: ${look.summary} (Filter: ${look.filter}, Brightness: ${look.brightness}%, Contrast: ${look.contrast}%, Saturation: ${look.saturation}%).`,
      mediaPreview: { kind: 'image', dataUrl: editedDataUrl, title: `Edited ${attachment.name}` },
      openStudioSection: 'image_edit',
      tone: 'excited',
    };
  }

  // 3. VIDEO EDIT (honest handoff into Video Editor timeline with live controls)
  if (task === 'video_edit') {
    return {
      replyText:
        'Video editing (trim, speed, filters, rotation, caption export) works fully offline inside Media Studio! Tap "Open Video Editor" below to edit your video right on your device.',
      openStudioSection: 'video_edit',
      tone: 'normal',
    };
  }

  // 4. IMAGE GENERATION (cloud Gemini first on single key; free-tier styled poster PNG fallback!)
  if (task === 'image_gen') {
    let cloudErr = '';
    let paidRequired = false;
    let imgBase64 = '';
    let imgMime = 'image/png';
    let modelUsed = '';

    const payload = {
      prompt,
      aspectRatio: '1:1',
      sourceImageBase64: attachment?.mimeType?.startsWith('image/') ? attachment.base64Data : undefined,
      sourceMimeType: attachment?.mimeType?.startsWith('image/') ? attachment.mimeType : undefined,
    };

    try {
      if (isNativeAndroid()) {
        const r = await callNativeGenerateImage(payload);
        if (r.ok && r.imageBase64) {
          imgBase64 = r.imageBase64;
          imgMime = r.mimeType || 'image/png';
          modelUsed = r.model || 'Gemini Image';
        } else {
          paidRequired = Boolean(r.paidRequired);
          cloudErr = r.error || '';
        }
      } else {
        const resp = await fetch('/api/media/generate-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const json = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          paidRequired?: boolean;
          imageBase64?: string;
          mimeType?: string;
          model?: string;
          error?: string;
        };
        if (resp.ok && json.ok && json.imageBase64) {
          imgBase64 = json.imageBase64;
          imgMime = json.mimeType || 'image/png';
          modelUsed = json.model || 'Gemini Image';
        } else {
          paidRequired = Boolean(json.paidRequired || resp.status === 402);
          cloudErr = json.error || '';
        }
      }
    } catch {
      cloudErr = 'Network unavailable — created a local poster image instead.';
    }

    if (imgBase64) {
      const dataUrl = `data:${imgMime};base64,${imgBase64}`;
      await saveGeneratedToLibrary({
        title: prompt,
        category: 'generated_image',
        mimeType: imgMime,
        dataUrl,
        prompt,
        provider: modelUsed,
      });
      return {
        replyText: `I generated your image for "${prompt}"! You can download it right below or open it in Media Studio.`,
        mediaPreview: { kind: 'image', dataUrl, title: prompt },
        openStudioSection: 'image_gen',
        tone: 'excited',
      };
    }

    // Free-tier fallback: real rendered poster PNG + honest note about same single API key!
    const posterUrl = renderOfflinePosterPng(prompt);
    await saveGeneratedToLibrary({
      title: `Poster: ${prompt}`,
      category: 'generated_image',
      mimeType: 'image/png',
      dataUrl: posterUrl,
      prompt,
      provider: 'NEHA Offline Poster Studio',
    });
    const note = paidRequired
      ? 'Photorealistic AI image generation activates automatically when billing is enabled on your same single Gemini key. Meanwhile, I created this styled poster PNG right here for free!'
      : cloudErr || 'Created a styled poster PNG right here offline!';
    return {
      replyText: note,
      mediaPreview: { kind: 'image', dataUrl: posterUrl, title: prompt },
      openStudioSection: 'image_gen',
      tone: 'normal',
    };
  }

  // 5. VIDEO GENERATION (cloud Gemini Omni first on single key; free-tier storyboard + motion WebM clip!)
  let paidRequired = false;
  let vidBase64 = '';
  let vidMime = 'video/mp4';

  const payload = {
    prompt,
    aspectRatio: '16:9',
    sourceImageBase64: attachment?.mimeType?.startsWith('image/') ? attachment.base64Data : undefined,
    sourceMimeType: attachment?.mimeType?.startsWith('image/') ? attachment.mimeType : undefined,
  };

  try {
    if (isNativeAndroid()) {
      const r = await callNativeGenerateVideo(payload);
      if (r.ok && r.videoBase64) {
        vidBase64 = r.videoBase64;
        vidMime = r.mimeType || 'video/mp4';
      } else {
        paidRequired = Boolean(r.paidRequired);
      }
    } else {
      const resp = await fetch('/api/media/generate-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        paidRequired?: boolean;
        videoBase64?: string;
        mimeType?: string;
      };
      if (resp.ok && json.ok && json.videoBase64) {
        vidBase64 = json.videoBase64;
        vidMime = json.mimeType || 'video/mp4';
      } else {
        paidRequired = Boolean(json.paidRequired || resp.status === 402);
      }
    }
  } catch {
    // fallback below
  }

  if (vidBase64) {
    const dataUrl = `data:${vidMime};base64,${vidBase64}`;
    await saveGeneratedToLibrary({
      title: prompt,
      category: 'generated_video',
      mimeType: vidMime,
      dataUrl,
      prompt,
      provider: 'gemini-omni-1.2-flash',
    });
    return {
      replyText: `Your AI video for "${prompt}" is ready! Play or download it below.`,
      mediaPreview: { kind: 'video', dataUrl, title: prompt },
      openStudioSection: 'video_gen',
      tone: 'excited',
    };
  }

  // Free-tier real fallback: create a real WebM motion video clip + optional storyboard text
  const [motionUrl, storyboard] = await Promise.all([
    renderOfflineMotionWebm(prompt, attachment).catch(() => null),
    (async () => {
      try {
        if (isNativeAndroid()) {
          const r = await callNativeEnhancePrompt({ prompt, mode: 'video', language });
          return r.ok ? r.enhancedPrompt || '' : '';
        }
        const resp = await fetch('/api/media/enhance-prompt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt, mode: 'video', language }),
        });
        if (!resp.ok) return '';
        const j = (await resp.json()) as { enhancedPrompt?: string };
        return j.enhancedPrompt || '';
      } catch {
        return '';
      }
    })(),
  ]);

  if (motionUrl) {
    await saveGeneratedToLibrary({
      title: `Video: ${prompt}`,
      category: 'generated_video',
      mimeType: 'video/webm',
      dataUrl: motionUrl,
      prompt,
      provider: 'NEHA Offline Motion Creator',
    });
  }

  const explain = paidRequired
    ? 'Full AI text-to-video (gemini-omni-1.2-flash) unlocks automatically when billing is enabled on your same single Gemini key. For free, I rendered a motion video clip right here'
    : 'I created a local motion video clip right here';

  return {
    replyText: `${explain}${storyboard ? ` and wrote a 3-scene storyboard:\n\n${storyboard}` : '.'}`,
    mediaPreview: motionUrl ? { kind: 'video', dataUrl: motionUrl, title: prompt } : undefined,
    openStudioSection: 'video_gen',
    tone: 'normal',
  };
}
