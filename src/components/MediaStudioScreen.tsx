import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Brush,
  Check,
  Copy,
  Crop,
  Download,
  Eraser,
  Film,
  FlipHorizontal,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  RotateCcw,
  RotateCw,
  Scissors,
  Search,
  Send,
  Share2,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Video,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  deleteMediaItem,
  downloadDataUrl,
  listMediaItems,
  renameMediaItem,
  saveMediaItem,
  shareDataUrl,
} from '../utils/mediaLibrary';
import { makeId } from '../utils/storage';
import {
  callNativeEnhancePrompt,
  callNativeGenerateImage,
  callNativeGenerateVideo,
  callNativeSuggestEdit,
  isNativeAndroid,
  readNativeMediaStatus,
  saveNativeMediaToGallery,
  shareNativeMedia,
} from '../utils/nativeBridge';
import type { MediaLibraryCategory, MediaLibraryItem, MediaStudioSection } from '../types';

interface MediaStudioScreenProps {
  initialSection?: MediaStudioSection;
  onBack: () => void;
  onSendToChat: (text: string, mediaPreview?: { kind: 'image' | 'video'; dataUrl: string; title: string }) => void;
}

type FilterPreset = 'none' | 'cinematic' | 'vintage' | 'bw' | 'vivid' | 'sunset' | 'neon';
type CropRatio = 'free' | '1:1' | '16:9' | '9:16' | '4:3';

const SECTIONS: Array<{ id: MediaStudioSection; label: string; icon: typeof ImageIcon }> = [
  { id: 'image_gen', label: 'Image Studio', icon: Sparkles },
  { id: 'image_edit', label: 'Image Editor', icon: Sliders },
  { id: 'video_gen', label: 'Video Maker', icon: Film },
  { id: 'video_edit', label: 'Video Editor', icon: Scissors },
  { id: 'library', label: 'Library', icon: FolderOpen },
];

const POSTER_THEMES: Array<{ id: string; label: string; stops: [string, string, string]; accent: string }> = [
  { id: 'cosmic', label: 'NEHA Cosmic', stops: ['#090b24', '#3b0764', '#0e7490'], accent: '#e879f9' },
  { id: 'sunset', label: 'Golden Sunset', stops: ['#1e1b4b', '#be185d', '#f59e0b'], accent: '#fde047' },
  { id: 'aurora', label: 'Neon Aurora', stops: ['#042f2e', '#0369a1', '#4c1d95'], accent: '#5eead4' },
  { id: 'rose', label: 'Soft Rose', stops: ['#1f0a24', '#831843', '#4338ca'], accent: '#f9a8d4' },
  { id: 'obsidian', label: 'Dark Minimal', stops: ['#030712', '#111827', '#1e293b'], accent: '#38bdf8' },
];

function computeCssFilter(b: number, c: number, s: number, blur: number, preset: FilterPreset): string {
  const base = `brightness(${b}%) contrast(${c}%) saturate(${s}%)${blur > 0 ? ` blur(${blur}px)` : ''}`;
  switch (preset) {
    case 'cinematic':
      return `${base} contrast(112%) saturate(90%) sepia(12%)`;
    case 'vintage':
      return `${base} sepia(45%) contrast(94%) brightness(104%)`;
    case 'bw':
      return `${base} grayscale(100%) contrast(112%)`;
    case 'vivid':
      return `${base} saturate(142%) contrast(108%)`;
    case 'sunset':
      return `${base} sepia(28%) saturate(138%) hue-rotate(-10deg)`;
    case 'neon':
      return `${base} saturate(165%) contrast(118%) hue-rotate(12deg)`;
    default:
      return base;
  }
}

function getRatioDims(ratio: CropRatio, maxW: number): [number, number] {
  if (ratio === '1:1') return [maxW, maxW];
  if (ratio === '9:16') return [Math.round((maxW * 9) / 16), maxW];
  if (ratio === '4:3') return [maxW, Math.round((maxW * 3) / 4)];
  return [maxW, Math.round((maxW * 9) / 16)];
}

export function MediaStudioScreen({
  initialSection = 'image_gen',
  onBack,
  onSendToChat,
}: MediaStudioScreenProps) {
  const [section, setSection] = useState<MediaStudioSection>(initialSection);
  const [library, setLibrary] = useState<MediaLibraryItem[]>([]);
  const [toast, setToast] = useState('');
  const [providerNote, setProviderNote] = useState('');

  // Viewer modals
  const [viewerImage, setViewerImage] = useState<MediaLibraryItem | null>(null);
  const [viewerZoom, setViewerZoom] = useState(1);
  const [viewerShowOrig, setViewerShowOrig] = useState(false);
  const [viewerVideo, setViewerVideo] = useState<MediaLibraryItem | null>(null);

  // Image Studio (Prompt Enhancer + Real Poster/Wallpaper Canvas Creator)
  const [imgPrompt, setImgPrompt] = useState('');
  const [imgStyle, setImgStyle] = useState('Photorealistic Cinematic');
  const [imgAspect, setImgAspect] = useState<CropRatio>('1:1');
  const [imgLighting, setImgLighting] = useState('Soft Golden Hour');
  const [imgCamera, setImgCamera] = useState('85mm Portrait Lens');
  const [imgBackground, setImgBackground] = useState('Blurred Bokeh Lights');
  const [enhancingImg, setEnhancingImg] = useState(false);
  const [enhancedImgPrompt, setEnhancedImgPrompt] = useState('');
  const [generatingImg, setGeneratingImg] = useState(false);
  const [generatedImgUrl, setGeneratedImgUrl] = useState('');
  const [generatedImgNotice, setGeneratedImgNotice] = useState('');
  const [posterTitle, setPosterTitle] = useState('NEHA AI');
  const [posterSub, setPosterSub] = useState('Dreams in Neon Glow');
  const [posterTheme, setPosterTheme] = useState(POSTER_THEMES[0].id);
  const [posterPreview, setPosterPreview] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  // Image Editor state
  const [editSourceUrl, setEditSourceUrl] = useState('');
  const [editSourceName, setEditSourceName] = useState('photo.png');
  const [editBrightness, setEditBrightness] = useState(100);
  const [editContrast, setEditContrast] = useState(100);
  const [editSaturation, setEditSaturation] = useState(100);
  const [editBlur, setEditBlur] = useState(0);
  const [editFilter, setEditFilter] = useState<FilterPreset>('none');
  const [editRotation, setEditRotation] = useState(0);
  const [editFlipH, setEditFlipH] = useState(false);
  const [editCrop, setEditCrop] = useState<CropRatio>('free');
  const [editTextOverlay, setEditTextOverlay] = useState('');
  const [editTextColor, setEditTextColor] = useState('#ffffff');
  const [compareSlider, setCompareSlider] = useState(100);
  const [maskMode, setMaskMode] = useState<'off' | 'blur' | 'erase'>('off');
  const [maskBrushSize, setMaskBrushSize] = useState(28);
  const [maskStrokes, setMaskStrokes] = useState<Array<{ x: number; y: number; r: number; mode: 'blur' | 'erase' }>>([]);
  const [editInstruction, setEditInstruction] = useState('');
  const [suggestingEdit, setSuggestingEdit] = useState(false);
  const [editedDataUrl, setEditedDataUrl] = useState('');
  const editCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const editImgRef = useRef<HTMLImageElement | null>(null);
  const editFileRef = useRef<HTMLInputElement | null>(null);
  const editCamRef = useRef<HTMLInputElement | null>(null);
  const drawingMaskRef = useRef(false);

  // Video Maker (Photo-to-Video + Storyboard Script)
  const [vidPrompt, setVidPrompt] = useState('');
  const [vidAspect, setVidAspect] = useState<CropRatio>('16:9');
  const [vidStyle, setVidStyle] = useState('Cinematic Slow-Motion');
  const [vidScript, setVidScript] = useState('');
  const [enhancingVid, setEnhancingVid] = useState(false);
  const [generatingVid, setGeneratingVid] = useState(false);
  const [generatedVidUrl, setGeneratedVidUrl] = useState('');
  const [generatedVidNotice, setGeneratedVidNotice] = useState('');
  const [slideImages, setSlideImages] = useState<Array<{ id: string; dataUrl: string; caption: string }>>([]);
  const [slideDurationSec, setSlideDurationSec] = useState(3);
  const [slideMotion, setSlideMotion] = useState<'zoom_in' | 'zoom_out' | 'pan'>('zoom_in');
  const [renderingSlides, setRenderingSlides] = useState(false);
  const [renderPct, setRenderPct] = useState(0);
  const [renderedVideoUrl, setRenderedVideoUrl] = useState('');
  const slideInputRef = useRef<HTMLInputElement | null>(null);

  // Video Editor state
  const [veSrcUrl, setVeSrcUrl] = useState('');
  const [veSrcName, setVeSrcName] = useState('video.mp4');
  const [veDuration, setVeDuration] = useState(0);
  const [veTrimStart, setVeTrimStart] = useState(0);
  const [veTrimEnd, setVeTrimEnd] = useState(0);
  const [veSpeed, setVeSpeed] = useState(1);
  const [veMute, setVeMute] = useState(false);
  const [veCrop, setVeCrop] = useState<CropRatio>('free');
  const [veRotation, setVeRotation] = useState(0);
  const [veBrightness, setVeBrightness] = useState(100);
  const [veContrast, setVeContrast] = useState(100);
  const [veSaturation, setVeSaturation] = useState(100);
  const [veFilter, setVeFilter] = useState<FilterPreset>('none');
  const [veCaption, setVeCaption] = useState('');
  const [veExporting, setVeExporting] = useState(false);
  const [veExportPct, setVeExportPct] = useState(0);
  const [veOutputUrl, setVeOutputUrl] = useState('');
  const veVideoRef = useRef<HTMLVideoElement | null>(null);
  const veFileRef = useRef<HTMLInputElement | null>(null);

  // Library filter
  const [libSearch, setLibSearch] = useState('');
  const [libFilter, setLibFilter] = useState<'all' | MediaLibraryCategory>('all');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingText, setRenamingText] = useState('');

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? '' : curr)), 3200);
  }, []);

  const refreshLibrary = useCallback(async () => {
    const items = await listMediaItems();
    setLibrary(items);
  }, []);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    void refreshLibrary();
    if (isNativeAndroid()) {
      const nativeStatus = readNativeMediaStatus();
      if (nativeStatus?.note) setProviderNote(nativeStatus.note);
      return;
    }
    fetch('/api/media/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { note?: string } | null) => {
        if (d?.note) setProviderNote(d.note);
      })
      .catch(() => {});
  }, [refreshLibrary]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(''), 1800);
  };

  const handleSaveToLibrary = async (item: MediaLibraryItem) => {
    const ok = await saveMediaItem(item);
    if (ok) {
      await refreshLibrary();
      showToast(`Saved "${item.title}" to Media Library.`);
    } else {
      showToast('Could not save item (storage limit reached).');
    }
  };

  const handleShare = async (dataUrl: string, title: string, mimeType: string) => {
    if (isNativeAndroid() && dataUrl.startsWith('data:')) {
      const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const ok = shareNativeMedia(b64, mimeType, title);
      if (ok) {
        showToast('Opened Android share sheet.');
        return;
      }
    }
    const res = await shareDataUrl(dataUrl, title, mimeType);
    if (res === 'shared') showToast('Shared successfully.');
    else if (res === 'downloaded') showToast('Saved file to downloads.');
    else showToast('Could not share right now.');
  };

  const handleSaveDownload = (dataUrl: string, filename: string, mimeType = 'image/png') => {
    if (isNativeAndroid() && dataUrl.startsWith('data:')) {
      const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const ok = saveNativeMediaToGallery(b64, mimeType, filename);
      if (ok) {
        showToast(`Saved "${filename}" to Android Gallery (NEHA AI album)!`);
        return;
      }
    }
    downloadDataUrl(dataUrl, filename);
    showToast(`Downloaded "${filename}".`);
  };

  // --- Image Studio: Real free-tier Prompt Enhancement (Web + Android APK Parity) ---
  const handleEnhanceImagePrompt = async () => {
    if (!imgPrompt.trim()) return;
    setEnhancingImg(true);
    try {
      const payload = {
        prompt: imgPrompt,
        mode: 'image',
        style: imgStyle,
        aspectRatio: imgAspect,
        lighting: imgLighting,
        camera: imgCamera,
        background: imgBackground,
      };
      const json = isNativeAndroid()
        ? await callNativeEnhancePrompt(payload)
        : ((await (
            await fetch('/api/media/enhance-prompt', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            })
          ).json()) as { enhancedPrompt?: string; error?: string });

      if (json.enhancedPrompt) {
        setEnhancedImgPrompt(json.enhancedPrompt);
        await handleSaveToLibrary({
          id: makeId('prompt'),
          title: `Prompt: ${imgPrompt.slice(0, 28)}`,
          category: 'prompt',
          mimeType: 'text/plain',
          dataUrl: json.enhancedPrompt,
          prompt: imgPrompt,
          provider: 'Gemini Prompt Enhancer',
          createdAt: Date.now(),
        });
      } else {
        showToast(json.error || 'Prompt enhancement unavailable.');
      }
    } catch {
      showToast('Network error while enhancing prompt.');
    } finally {
      setEnhancingImg(false);
    }
  };

  // --- Image Studio: Real Canvas Wallpaper / Poster Creator ---
  const generatePosterGraphic = useCallback(() => {
    const theme = POSTER_THEMES.find((t) => t.id === posterTheme) || POSTER_THEMES[0];
    const [w, h] = getRatioDims(imgAspect === 'free' ? '1:1' : imgAspect, 1080);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, theme.stops[0]);
    grad.addColorStop(0.52, theme.stops[1]);
    grad.addColorStop(1, theme.stops[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Soft glowing orbs
    const addOrb = (cx: number, cy: number, r: number, color: string) => {
      const g = ctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
      g.addColorStop(0, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    };
    addOrb(w * 0.25, h * 0.28, w * 0.45, `${theme.accent}55`);
    addOrb(w * 0.78, h * 0.72, w * 0.48, 'rgba(56,189,248,0.38)');

    // Glass card border
    const pad = Math.round(Math.min(w, h) * 0.07);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = Math.max(2, Math.round(w * 0.004));
    ctx.beginPath();
    ctx.roundRect(pad, pad, w - pad * 2, h - pad * 2, 36);
    ctx.stroke();

    // Title
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const titleSize = Math.round(Math.min(w, h) * 0.11);
    ctx.font = `700 ${titleSize}px sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = theme.accent;
    ctx.shadowBlur = 28;
    ctx.fillText((posterTitle || 'NEHA AI').slice(0, 40), w / 2, h * 0.46, w - pad * 3);

    // Subtitle
    ctx.shadowBlur = 0;
    const subSize = Math.round(Math.min(w, h) * 0.045);
    ctx.font = `500 ${subSize}px sans-serif`;
    ctx.fillStyle = 'rgba(241,245,249,0.9)';
    ctx.fillText((posterSub || '').slice(0, 70), w / 2, h * 0.58, w - pad * 3);

    // Footer watermark badge
    const footSize = Math.round(Math.min(w, h) * 0.026);
    ctx.font = `600 ${footSize}px sans-serif`;
    ctx.fillStyle = 'rgba(226,232,240,0.65)';
    ctx.fillText(`${imgStyle} • ${imgAspect === 'free' ? '1:1' : imgAspect}`, w / 2, h - pad * 1.45);

    const url = canvas.toDataURL('image/png');
    setPosterPreview(url);
  }, [imgAspect, imgStyle, posterSub, posterTheme, posterTitle]);

  useEffect(() => {
    if (section === 'image_gen' && !posterPreview) {
      generatePosterGraphic();
    }
  }, [generatePosterGraphic, posterPreview, section]);

  // --- Image Editor Canvas Render ---
  const renderEditorCanvas = useCallback(() => {
    const img = editImgRef.current;
    const canvas = editCanvasRef.current;
    if (!img || !canvas || !img.naturalWidth) return;

    const rot = ((editRotation % 360) + 360) % 360;
    const swapped = rot === 90 || rot === 270;
    const srcW = img.naturalWidth;
    const srcH = img.naturalHeight;

    let sx = 0;
    let sy = 0;
    let sw = srcW;
    let sh = srcH;
    if (editCrop !== 'free') {
      const targetRatio =
        editCrop === '1:1' ? 1 : editCrop === '16:9' ? 16 / 9 : editCrop === '9:16' ? 9 / 16 : 4 / 3;
      const curRatio = srcW / srcH;
      if (curRatio > targetRatio) {
        sw = srcH * targetRatio;
        sx = (srcW - sw) / 2;
      } else {
        sh = srcW / targetRatio;
        sy = (srcH - sh) / 2;
      }
    }

    const maxEdge = 1080;
    const scale = Math.min(1, maxEdge / Math.max(sw, sh));
    const drawW = Math.round(sw * scale);
    const drawH = Math.round(sh * scale);

    canvas.width = swapped ? drawH : drawW;
    canvas.height = swapped ? drawW : drawH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.scale(editFlipH ? -1 : 1, 1);
    ctx.filter = computeCssFilter(editBrightness, editContrast, editSaturation, editBlur, editFilter);
    ctx.drawImage(img, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    // Apply mask brush strokes (blur spot or soft erase)
    for (const st of maskStrokes) {
      const px = st.x * canvas.width;
      const py = st.y * canvas.height;
      const pr = st.r * (canvas.width / 500);
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.clip();
      if (st.mode === 'erase') {
        ctx.clearRect(px - pr, py - pr, pr * 2, pr * 2);
      } else {
        ctx.filter = 'blur(12px)';
        ctx.drawImage(canvas, 0, 0);
      }
      ctx.restore();
    }

    if (editTextOverlay.trim()) {
      const fs = Math.max(20, Math.round(canvas.width * 0.065));
      ctx.font = `700 ${fs}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = editTextColor;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.lineWidth = Math.max(3, Math.round(fs * 0.08));
      ctx.strokeText(editTextOverlay.trim(), canvas.width / 2, canvas.height - fs * 0.85, canvas.width - 32);
      ctx.fillText(editTextOverlay.trim(), canvas.width / 2, canvas.height - fs * 0.85, canvas.width - 32);
    }

    try {
      setEditedDataUrl(canvas.toDataURL('image/png'));
    } catch {
      // ignore tainted canvas
    }
  }, [
    editBlur,
    editBrightness,
    editContrast,
    editCrop,
    editFilter,
    editFlipH,
    editRotation,
    editSaturation,
    editTextColor,
    editTextOverlay,
    maskStrokes,
  ]);

  useEffect(() => {
    if (!editSourceUrl) return;
    const img = new Image();
    img.onload = () => {
      editImgRef.current = img;
      renderEditorCanvas();
    };
    img.src = editSourceUrl;
  }, [editSourceUrl, renderEditorCanvas]);

  useEffect(() => {
    if (editImgRef.current) renderEditorCanvas();
  }, [renderEditorCanvas]);

  const handleLoadImageForEdit = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      setEditSourceUrl(url);
      setEditSourceName(file.name);
      setMaskStrokes([]);
      setEditBrightness(100);
      setEditContrast(100);
      setEditSaturation(100);
      setEditBlur(0);
      setEditFilter('none');
      setEditRotation(0);
      setEditFlipH(false);
      setEditCrop('free');
      setEditTextOverlay('');
      setCompareSlider(100);
    };
    reader.readAsDataURL(file);
  };

  const handleMaskPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (maskMode === 'off') return;
    const canvas = editCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    setMaskStrokes((prev) => [...prev.slice(-180), { x, y, r: maskBrushSize, mode: maskMode }]);
  };

  const handleGenerateAiImage = async () => {
    const usePrompt = (enhancedImgPrompt || imgPrompt).trim();
    if (!usePrompt) return;
    setGeneratingImg(true);
    setGeneratedImgNotice('');
    try {
      const payload = {
        prompt: usePrompt,
        style: imgStyle,
        aspectRatio: imgAspect === 'free' ? '1:1' : imgAspect,
      };
      const json = isNativeAndroid()
        ? await callNativeGenerateImage(payload)
        : ((await (
            await fetch('/api/media/generate-image', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            })
          ).json()) as {
            ok?: boolean;
            paidRequired?: boolean;
            imageBase64?: string;
            mimeType?: string;
            model?: string;
            error?: string;
          });

      if (json.ok && json.imageBase64) {
        const mime = json.mimeType || 'image/png';
        const dataUrl = `data:${mime};base64,${json.imageBase64}`;
        setGeneratedImgUrl(dataUrl);
        setGeneratedImgNotice(`Generated with ${json.model || 'Gemini Image AI'} using your single API key!`);
        await handleSaveToLibrary({
          id: makeId('aimg'),
          title: `AI: ${imgPrompt.slice(0, 28) || 'Generated Image'}`,
          category: 'generated_image',
          mimeType: mime,
          dataUrl,
          prompt: usePrompt,
          provider: json.model || 'Gemini Image AI',
          createdAt: Date.now(),
        });
      } else {
        setGeneratedImgNotice(
          json.error ||
            'AI image generation requires billing enabled on your single Gemini API key. Use Enhance Prompt or Poster Creator anytime on the free key!'
        );
      }
    } catch {
      setGeneratedImgNotice('Network error while contacting Gemini Image AI.');
    } finally {
      setGeneratingImg(false);
    }
  };

  const handleSuggestEdit = async () => {
    if (!editInstruction.trim()) return;
    setSuggestingEdit(true);
    try {
      const b64 = editSourceUrl.includes(',') ? editSourceUrl.split(',')[1] : '';
      const mime = editSourceUrl.match(/^data:([^;]+);/)?.[1] || 'image/jpeg';
      const payload = {
        imageBase64: b64.length < 4_500_000 ? b64 : '',
        mimeType: mime,
        instruction: editInstruction,
      };
      const json = isNativeAndroid()
        ? await callNativeSuggestEdit(payload)
        : ((await (
            await fetch('/api/media/suggest-edit', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            })
          ).json()) as {
            brightness?: number;
            contrast?: number;
            saturation?: number;
            blur?: number;
            filter?: string;
            summary?: string;
            error?: string;
          });
      if (json.filter) {
        setEditBrightness(json.brightness ?? 100);
        setEditContrast(json.contrast ?? 100);
        setEditSaturation(json.saturation ?? 100);
        setEditBlur(json.blur ?? 0);
        setEditFilter(json.filter as FilterPreset);
        showToast(json.summary || 'Smart look preset applied!');
      } else {
        showToast(json.error || 'Could not suggest edit preset.');
      }
    } catch {
      showToast('Network error while asking NEHA for edit settings.');
    } finally {
      setSuggestingEdit(false);
    }
  };

  // --- Video Maker: Storyboard Script + Single-Key AI Video + Real Slideshow WebM Export ---
  const handleEnhanceVideoPrompt = async () => {
    if (!vidPrompt.trim()) return;
    setEnhancingVid(true);
    try {
      const payload = {
        prompt: vidPrompt,
        mode: 'video',
        style: vidStyle,
        aspectRatio: vidAspect,
      };
      const json = isNativeAndroid()
        ? await callNativeEnhancePrompt(payload)
        : ((await (
            await fetch('/api/media/enhance-prompt', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            })
          ).json()) as { enhancedPrompt?: string; error?: string });
      if (json.enhancedPrompt) {
        setVidScript(json.enhancedPrompt);
        await handleSaveToLibrary({
          id: makeId('vprompt'),
          title: `Video Script: ${vidPrompt.slice(0, 24)}`,
          category: 'prompt',
          mimeType: 'text/plain',
          dataUrl: json.enhancedPrompt,
          prompt: vidPrompt,
          provider: 'Gemini Storyboard Generator',
          createdAt: Date.now(),
        });
      } else {
        showToast(json.error || 'Script generation unavailable.');
      }
    } catch {
      showToast('Network error generating video script.');
    } finally {
      setEnhancingVid(false);
    }
  };

  const handleGenerateAiVideo = async () => {
    const usePrompt = (vidScript || vidPrompt).trim();
    if (!usePrompt) return;
    setGeneratingVid(true);
    setGeneratedVidNotice('');
    try {
      const payload = {
        prompt: usePrompt,
        style: vidStyle,
        aspectRatio: vidAspect === '9:16' ? '9:16' : '16:9',
      };
      const json = isNativeAndroid()
        ? await callNativeGenerateVideo(payload)
        : ((await (
            await fetch('/api/media/generate-video', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            })
          ).json()) as {
            ok?: boolean;
            paidRequired?: boolean;
            videoBase64?: string;
            mimeType?: string;
            model?: string;
            error?: string;
          });

      if (json.ok && json.videoBase64) {
        const mime = json.mimeType || 'video/mp4';
        const dataUrl = `data:${mime};base64,${json.videoBase64}`;
        setGeneratedVidUrl(dataUrl);
        setGeneratedVidNotice(`Generated with ${json.model || 'Gemini Omni Flash'} using your single API key!`);
        await handleSaveToLibrary({
          id: makeId('avid'),
          title: `AI Video: ${vidPrompt.slice(0, 24) || 'Generated Clip'}`,
          category: 'generated_video',
          mimeType: mime,
          dataUrl,
          prompt: usePrompt,
          provider: json.model || 'Gemini Omni Flash',
          createdAt: Date.now(),
        });
      } else {
        setGeneratedVidNotice(
          json.error ||
            'AI text-to-video requires billing enabled on your single Gemini API key. Use Photo-to-Video Creator or Storyboard Director on the free key!'
        );
      }
    } catch {
      setGeneratedVidNotice('Network error while contacting Gemini Video AI.');
    } finally {
      setGeneratingVid(false);
    }
  };

  const handleAddSlides = (files: FileList | null) => {
    if (!files) return;
    Array.from(files)
      .slice(0, 8 - slideImages.length)
      .forEach((file) => {
        const reader = new FileReader();
        reader.onload = () => {
          setSlideImages((prev) => [
            ...prev,
            { id: makeId('slide'), dataUrl: String(reader.result || ''), caption: '' },
          ]);
        };
        reader.readAsDataURL(file);
      });
  };

  const handleExportSlideshowVideo = async () => {
    if (slideImages.length === 0) return;
    if (typeof MediaRecorder === 'undefined') {
      showToast('Video recording is not supported in this browser.');
      return;
    }
    setRenderingSlides(true);
    setRenderPct(2);
    setRenderedVideoUrl('');

    try {
      const loaded: Array<{ img: HTMLImageElement; caption: string }> = [];
      for (const s of slideImages) {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Failed to load slide image'));
          el.src = s.dataUrl;
        });
        loaded.push({ img, caption: s.caption });
      }

      const [cw, ch] = getRatioDims(vidAspect === 'free' ? '16:9' : vidAspect, 720);
      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      const stream = canvas.captureStream(24);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
      });
      recorder.start();

      const fps = 24;
      const framesPerSlide = Math.max(24, Math.round(slideDurationSec * fps));
      const totalFrames = framesPerSlide * loaded.length;

      for (let i = 0; i < totalFrames; i++) {
        const sIdx = Math.floor(i / framesPerSlide);
        const localT = (i % framesPerSlide) / framesPerSlide;
        const { img, caption } = loaded[sIdx];

        ctx.fillStyle = '#050614';
        ctx.fillRect(0, 0, cw, ch);

        const baseScale = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
        const zoom =
          slideMotion === 'zoom_in' ? 1 + localT * 0.14 : slideMotion === 'zoom_out' ? 1.14 - localT * 0.14 : 1.08;
        const panX = slideMotion === 'pan' ? (localT - 0.5) * cw * 0.08 : 0;
        const dw = img.naturalWidth * baseScale * zoom;
        const dh = img.naturalHeight * baseScale * zoom;

        // Smooth fade in/out
        const alpha = localT < 0.1 ? localT / 0.1 : localT > 0.9 ? (1 - localT) / 0.1 : 1;
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        ctx.drawImage(img, (cw - dw) / 2 + panX, (ch - dh) / 2, dw, dh);
        ctx.globalAlpha = 1;

        if (caption.trim()) {
          ctx.fillStyle = 'rgba(0,0,0,0.58)';
          ctx.fillRect(0, ch - 76, cw, 76);
          ctx.fillStyle = '#ffffff';
          ctx.font = '700 24px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(caption.trim(), cw / 2, ch - 32, cw - 40);
        }

        setRenderPct(Math.round(((i + 1) / totalFrames) * 98));
        await new Promise((r) => window.setTimeout(r, Math.round(1000 / fps)));
      }

      recorder.stop();
      const blob = await donePromise;
      const dataUrl = await new Promise<string>((resolve) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result || ''));
        fr.readAsDataURL(blob);
      });
      setRenderedVideoUrl(dataUrl);
      setRenderPct(100);
      await handleSaveToLibrary({
        id: makeId('vid'),
        title: `Video_${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        category: 'generated_video',
        mimeType: 'video/webm',
        dataUrl,
        prompt: vidPrompt || `${slideImages.length} photo slideshow`,
        provider: 'NEHA Local Video Engine',
        createdAt: Date.now(),
        durationSec: slideImages.length * slideDurationSec,
        sizeBytes: blob.size,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Video export failed.');
    } finally {
      setRenderingSlides(false);
    }
  };

  // --- Video Editor: Real Local Trim + Filter + Rotate + Speed + Subtitle Export ---
  const handleLoadEditVideo = (file: File | undefined) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setVeSrcUrl(url);
    setVeSrcName(file.name);
    setVeOutputUrl('');
    setVeTrimStart(0);
    setVeTrimEnd(0);
  };

  const handleExportEditedVideo = async () => {
    const srcVid = veVideoRef.current;
    if (!srcVid || !veSrcUrl || typeof MediaRecorder === 'undefined') {
      showToast('Load a video first to export.');
      return;
    }
    const endAt = veTrimEnd > veTrimStart ? veTrimEnd : srcVid.duration || 5;
    const startAt = Math.max(0, Math.min(veTrimStart, endAt - 0.5));
    setVeExporting(true);
    setVeExportPct(2);
    setVeOutputUrl('');

    try {
      const rot = ((veRotation % 360) + 360) % 360;
      const swapped = rot === 90 || rot === 270;
      const baseW = srcVid.videoWidth || 640;
      const baseH = srcVid.videoHeight || 360;
      let cw = swapped ? baseH : baseW;
      let ch = swapped ? baseW : baseH;
      if (veCrop !== 'free') {
        [cw, ch] = getRatioDims(veCrop, 720);
      } else {
        const s = Math.min(1, 720 / Math.max(cw, ch));
        cw = Math.round(cw * s);
        ch = Math.round(ch * s);
      }

      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      const outStream = canvas.captureStream(24);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(outStream, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
      });

      srcVid.currentTime = startAt;
      srcVid.playbackRate = veSpeed;
      srcVid.muted = true;
      await new Promise((r) => window.setTimeout(r, 150));

      recorder.start();
      await srcVid.play();

      await new Promise<void>((resolve) => {
        const draw = () => {
          if (srcVid.currentTime >= endAt || srcVid.ended || srcVid.paused) {
            resolve();
            return;
          }
          ctx.fillStyle = '#000';
          ctx.fillRect(0, 0, cw, ch);
          ctx.save();
          ctx.translate(cw / 2, ch / 2);
          ctx.rotate((rot * Math.PI) / 180);
          ctx.filter = computeCssFilter(veBrightness, veContrast, veSaturation, 0, veFilter);
          const targetW = swapped ? ch : cw;
          const targetH = swapped ? cw : ch;
          const scale = Math.max(targetW / baseW, targetH / baseH);
          const dw = baseW * scale;
          const dh = baseH * scale;
          ctx.drawImage(srcVid, -dw / 2, -dh / 2, dw, dh);
          ctx.restore();

          if (veCaption.trim()) {
            ctx.fillStyle = 'rgba(0,0,0,0.62)';
            ctx.fillRect(16, ch - 68, cw - 32, 52);
            ctx.fillStyle = '#ffffff';
            ctx.font = '700 22px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(veCaption.trim(), cw / 2, ch - 34, cw - 52);
          }

          const pct = Math.round(((srcVid.currentTime - startAt) / Math.max(0.5, endAt - startAt)) * 98);
          setVeExportPct(Math.max(2, Math.min(98, pct)));
          window.requestAnimationFrame(draw);
        };
        draw();
      });

      srcVid.pause();
      recorder.stop();
      const blob = await donePromise;
      const dataUrl = await new Promise<string>((resolve) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result || ''));
        fr.readAsDataURL(blob);
      });
      setVeOutputUrl(dataUrl);
      setVeExportPct(100);
      await handleSaveToLibrary({
        id: makeId('vedit'),
        title: `Edited_${veSrcName.replace(/\.[^.]+$/, '')}`,
        category: 'edited_video',
        mimeType: 'video/webm',
        dataUrl,
        provider: 'NEHA Local Video Editor',
        createdAt: Date.now(),
        durationSec: Math.round((endAt - startAt) / veSpeed),
        sizeBytes: blob.size,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Video export failed.');
    } finally {
      setVeExporting(false);
    }
  };

  const filteredLibrary = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    return library.filter((item) => {
      if (libFilter !== 'all' && item.category !== libFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.prompt || '').toLowerCase().includes(q) ||
        item.provider.toLowerCase().includes(q)
      );
    });
  }, [libFilter, libSearch, library]);

  return (
    <div className="relative flex min-h-screen w-full flex-col bg-[#050614] text-slate-100">
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(circle at 18% 12%, rgba(168, 85, 247, 0.2), transparent 42%), radial-gradient(circle at 86% 24%, rgba(37, 99, 235, 0.2), transparent 44%)',
        }}
        aria-hidden="true"
      />

      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-4 sm:px-6">
        {/* Header */}
        <header className="neha-neon-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="neha-3d-btn inline-flex h-10 w-10 items-center justify-center rounded-xl text-sky-100"
              aria-label="Back to NEHA"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div>
              <h1 className="font-display text-lg font-bold text-white sm:text-xl">
                NEHA AI Media Studio
              </h1>
              <p className="text-xs text-cyan-200/85">
                Real Image Editor, Video Maker, Video Editor, Prompt Studio &amp; Library
              </p>
            </div>
          </div>
          {toast ? (
            <span className="rounded-xl border border-cyan-400/40 bg-cyan-950/60 px-3 py-1.5 text-xs font-medium text-cyan-100">
              {toast}
            </span>
          ) : null}
        </header>

        {/* Section Tabs */}
        <nav className="neha-neon-panel flex gap-2 overflow-x-auto rounded-2xl p-2">
          {SECTIONS.map((s) => {
            const Icon = s.icon;
            const active = section === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSection(s.id)}
                className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-all sm:text-sm ${
                  active ? 'neha-3d-btn-accent text-white' : 'neha-3d-btn text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{s.label}</span>
              </button>
            );
          })}
        </nav>

        {/* SECTION 1: IMAGE STUDIO */}
        {section === 'image_gen' ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="neha-neon-panel space-y-4 rounded-2xl p-4 sm:p-5">
              <div>
                <h2 className="font-display text-base font-bold text-white">AI Prompt Enhancer</h2>
                <p className="mt-1 text-xs text-slate-300">
                  Hindi, Hinglish, Assamese, Bengali, ya English me apna idea likho — free-tier Gemini usse detailed cinematic image prompt me convert karega.
                </p>
              </div>

              <div className="rounded-xl border border-amber-400/30 bg-amber-950/30 p-3 text-xs text-amber-100/95">
                {providerNote ||
                  'Cloud photorealistic image generation (Nano Banana / Omni Flash) requires a paid Gemini API key. Local Poster/Wallpaper creation, Full Image Editor, and Prompt Enhancement are 100% active right now.'}
              </div>

              <textarea
                value={imgPrompt}
                onChange={(e) => setImgPrompt(e.target.value)}
                rows={3}
                placeholder="e.g. Ek sunset beach par glowing neon dress me futuristic portrait..."
                className="neha-3d-inset w-full rounded-xl p-3 text-sm text-white placeholder:text-slate-500 focus:outline-none"
              />

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <label className="space-y-1 text-[11px] text-slate-300">
                  <span>Style</span>
                  <select
                    value={imgStyle}
                    onChange={(e) => setImgStyle(e.target.value)}
                    className="neha-3d-inset w-full rounded-lg px-2.5 py-2 text-xs text-white"
                  >
                    <option>Photorealistic Cinematic</option>
                    <option>Anime Illustration</option>
                    <option>3D Stylized Render</option>
                    <option>Portrait Photography</option>
                    <option>Product Studio Shot</option>
                    <option>Minimal Wallpaper</option>
                    <option>Fantasy Digital Art</option>
                  </select>
                </label>
                <label className="space-y-1 text-[11px] text-slate-300">
                  <span>Aspect Ratio</span>
                  <select
                    value={imgAspect}
                    onChange={(e) => setImgAspect(e.target.value as CropRatio)}
                    className="neha-3d-inset w-full rounded-lg px-2.5 py-2 text-xs text-white"
                  >
                    <option value="1:1">1:1 Square</option>
                    <option value="9:16">9:16 Portrait</option>
                    <option value="16:9">16:9 Landscape</option>
                    <option value="4:3">4:3 Classic</option>
                  </select>
                </label>
                <label className="space-y-1 text-[11px] text-slate-300">
                  <span>Lighting</span>
                  <select
                    value={imgLighting}
                    onChange={(e) => setImgLighting(e.target.value)}
                    className="neha-3d-inset w-full rounded-lg px-2.5 py-2 text-xs text-white"
                  >
                    <option>Soft Golden Hour</option>
                    <option>Neon Cyberpunk Glow</option>
                    <option>Studio Rim Light</option>
                    <option>Moonlit Blue</option>
                    <option>Bright Natural Daylight</option>
                  </select>
                </label>
                <label className="space-y-1 text-[11px] text-slate-300">
                  <span>Camera</span>
                  <select
                    value={imgCamera}
                    onChange={(e) => setImgCamera(e.target.value)}
                    className="neha-3d-inset w-full rounded-lg px-2.5 py-2 text-xs text-white"
                  >
                    <option>85mm Portrait Lens</option>
                    <option>Wide Angle 24mm</option>
                    <option>Macro Close-Up</option>
                    <option>Drone Aerial View</option>
                    <option>Eye-Level Medium Shot</option>
                  </select>
                </label>
                <label className="col-span-2 space-y-1 text-[11px] text-slate-300">
                  <span>Background</span>
                  <input
                    value={imgBackground}
                    onChange={(e) => setImgBackground(e.target.value)}
                    className="neha-3d-inset w-full rounded-lg px-2.5 py-2 text-xs text-white"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={enhancingImg || !imgPrompt.trim()}
                  onClick={handleEnhanceImagePrompt}
                  className="neha-3d-btn-cyan inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold disabled:opacity-50"
                >
                  {enhancingImg ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                  <span>{enhancingImg ? 'Enhancing…' : 'Enhance Prompt (Free)'}</span>
                </button>
                <button
                  type="button"
                  disabled={generatingImg || (!imgPrompt.trim() && !enhancedImgPrompt.trim())}
                  onClick={handleGenerateAiImage}
                  className="neha-3d-btn-accent inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold disabled:opacity-50"
                >
                  {generatingImg ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  <span>{generatingImg ? 'Generating Image…' : 'Generate AI Image (Single Key)'}</span>
                </button>
              </div>
              {generatedImgNotice ? (
                <div className="rounded-xl border border-sky-400/30 bg-sky-950/35 p-2.5 text-xs text-sky-100">
                  {generatedImgNotice}
                </div>
              ) : null}
              {generatedImgUrl ? (
                <div className="neha-3d-card space-y-2.5 rounded-xl p-3">
                  <img src={generatedImgUrl} alt="Generated AI artwork" className="max-h-72 w-full rounded-lg object-contain bg-[#030510]" />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => handleSaveDownload(generatedImgUrl, `neha-ai-${Date.now()}.png`, 'image/png')} className="neha-3d-btn inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs">
                      <Download className="h-3.5 w-3.5" />Save
                    </button>
                    <button type="button" onClick={() => handleShare(generatedImgUrl, 'NEHA AI Image', 'image/png')} className="neha-3d-btn inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs">
                      <Share2 className="h-3.5 w-3.5" />Share
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditSourceUrl(generatedImgUrl);
                        setEditSourceName('ai-image.png');
                        setSection('image_edit');
                      }}
                      className="neha-3d-btn-cyan inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold"
                    >
                      <Sliders className="h-3.5 w-3.5" />Open in Editor
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSendToChat(imgPrompt || 'Generated AI image', { kind: 'image', dataUrl: generatedImgUrl, title: 'AI Generated Image' });
                        onBack();
                      }}
                      className="neha-3d-btn-emerald inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold"
                    >
                      <Send className="h-3.5 w-3.5" />Chat
                    </button>
                  </div>
                </div>
              ) : null}

              {enhancedImgPrompt ? (
                <div className="neha-3d-card space-y-2 rounded-xl p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                      Enhanced Prompt
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => copyText('img_p', enhancedImgPrompt)}
                        className="neha-3d-btn inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs"
                      >
                        {copiedKey === 'img_p' ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedKey === 'img_p' ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSendToChat(`Enhanced Image Prompt:\n${enhancedImgPrompt}`);
                          onBack();
                        }}
                        className="neha-3d-btn-cyan inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Send to Chat</span>
                      </button>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-100">{enhancedImgPrompt}</p>
                </div>
              ) : null}
            </section>

            {/* Offline Wallpaper / Social Graphic Creator */}
            <section className="neha-neon-panel space-y-4 rounded-2xl p-4 sm:p-5">
              <div>
                <h2 className="font-display text-base font-bold text-white">Local Wallpaper &amp; Poster Creator</h2>
                <p className="mt-1 text-xs text-slate-300">
                  Works 100% offline — creates real high-res PNG neon wallpapers, quotes, and social graphics.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  value={posterTitle}
                  onChange={(e) => setPosterTitle(e.target.value)}
                  placeholder="Main headline text…"
                  className="neha-3d-inset rounded-xl px-3 py-2 text-xs text-white"
                />
                <input
                  value={posterSub}
                  onChange={(e) => setPosterSub(e.target.value)}
                  placeholder="Subtitle / quote…"
                  className="neha-3d-inset rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                {POSTER_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPosterTheme(t.id)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                      posterTheme === t.id ? 'neha-3d-btn-accent' : 'neha-3d-btn text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={generatePosterGraphic}
                className="neha-3d-btn-cyan inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl text-xs font-bold"
              >
                <Sparkles className="h-4 w-4" />
                <span>Render HD Graphic</span>
              </button>

              {posterPreview ? (
                <div className="space-y-2.5">
                  <img
                    src={posterPreview}
                    alt="Generated graphic preview"
                    className="max-h-72 w-full rounded-xl border border-sky-400/25 object-contain bg-[#040612]"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleSaveToLibrary({
                          id: makeId('img'),
                          title: posterTitle || 'NEHA Graphic',
                          category: 'generated_image',
                          mimeType: 'image/png',
                          dataUrl: posterPreview,
                          prompt: `${posterTitle} — ${posterSub}`,
                          provider: 'NEHA Local Graphic Engine',
                          createdAt: Date.now(),
                        })
                      }
                      className="neha-3d-btn-emerald inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>Save to Library</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadDataUrl(posterPreview, `${posterTitle || 'neha-poster'}.png`)}
                      className="neha-3d-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download PNG</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditSourceUrl(posterPreview);
                        setEditSourceName(`${posterTitle || 'poster'}.png`);
                        setSection('image_edit');
                      }}
                      className="neha-3d-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                    >
                      <Sliders className="h-3.5 w-3.5" />
                      <span>Open in Editor</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleShare(posterPreview, posterTitle || 'NEHA Graphic', 'image/png')}
                      className="neha-3d-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      <span>Share</span>
                    </button>
                  </div>
                </div>
              ) : null}
            </section>
          </div>
        ) : null}

        {/* SECTION 2: IMAGE EDITOR */}
        {section === 'image_edit' ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.2fr_0.9fr]">
            <section className="neha-neon-panel flex flex-col gap-3 rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-white">Real Image Editor (Offline + Gemini Assist)</h2>
                <div className="flex gap-2">
                  <input
                    ref={editFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      handleLoadImageForEdit(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={editCamRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      handleLoadImageForEdit(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => editFileRef.current?.click()}
                    className="neha-3d-btn-cyan inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => editCamRef.current?.click()}
                    className="neha-3d-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    <span>Camera</span>
                  </button>
                </div>
              </div>

              {!editSourceUrl ? (
                <div className="flex min-h-[300px] flex-col items-center justify-center rounded-2xl border border-dashed border-sky-400/35 bg-[#070B1E]/60 p-6 text-center">
                  <ImageIcon className="mb-3 h-10 w-10 text-cyan-300/75" />
                  <p className="text-sm font-semibold text-white">Select or capture a photo to edit</p>
                  <p className="mt-1 text-xs text-slate-400">
                    Original image is never overwritten — save, compare before/after, blur/erase regions, crop, rotate, add text &amp; share.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative overflow-hidden rounded-xl border border-sky-400/30 bg-[#030510]">
                    {compareSlider < 100 ? (
                      <img
                        src={editSourceUrl}
                        alt="Original"
                        className="pointer-events-none max-h-[420px] w-full object-contain"
                      />
                    ) : null}
                    <canvas
                      ref={editCanvasRef}
                      onPointerDown={(e) => {
                        drawingMaskRef.current = true;
                        handleMaskPointer(e);
                      }}
                      onPointerMove={(e) => {
                        if (drawingMaskRef.current) handleMaskPointer(e);
                      }}
                      onPointerUp={() => {
                        drawingMaskRef.current = false;
                      }}
                      onPointerLeave={() => {
                        drawingMaskRef.current = false;
                      }}
                      style={
                        compareSlider < 100
                          ? {
                              position: 'absolute',
                              inset: 0,
                              width: '100%',
                              height: '100%',
                              objectFit: 'contain',
                              clipPath: `inset(0 ${100 - compareSlider}% 0 0)`,
                            }
                          : undefined
                      }
                      className={`mx-auto block max-h-[420px] w-full object-contain ${
                        maskMode !== 'off' ? 'cursor-crosshair touch-none' : ''
                      }`}
                    />
                  </div>

                  <div className="flex items-center gap-3 text-xs text-slate-300">
                    <span>Before</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={compareSlider}
                      onChange={(e) => setCompareSlider(Number(e.target.value))}
                      className="flex-1 accent-cyan-400"
                    />
                    <span>After ({compareSlider}%)</span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!editedDataUrl}
                      onClick={() =>
                        handleSaveToLibrary({
                          id: makeId('edit'),
                          title: `Edited_${editSourceName.replace(/\.[^.]+$/, '')}`,
                          category: 'edited_image',
                          mimeType: 'image/png',
                          dataUrl: editedDataUrl,
                          originalDataUrl: editSourceUrl,
                          prompt: editInstruction || editFilter,
                          provider: 'NEHA Local Image Editor',
                          createdAt: Date.now(),
                        })
                      }
                      className="neha-3d-btn-emerald inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>Save Copy</span>
                    </button>
                    <button
                      type="button"
                      disabled={!editedDataUrl}
                      onClick={() => handleSaveDownload(editedDataUrl, `edited-${editSourceName.replace(/\.[^.]+$/, '')}.png`, 'image/png')}
                      className="neha-3d-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download / Gallery</span>
                    </button>
                    <button
                      type="button"
                      disabled={!editedDataUrl}
                      onClick={() => handleShare(editedDataUrl, editSourceName, 'image/png')}
                      className="neha-3d-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      <span>Share</span>
                    </button>
                    <button
                      type="button"
                      disabled={!editedDataUrl}
                      onClick={() => {
                        onSendToChat(`Edited image: ${editSourceName}`, {
                          kind: 'image',
                          dataUrl: editedDataUrl,
                          title: editSourceName,
                        });
                        onBack();
                      }}
                      className="neha-3d-btn-accent inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Send to Chat</span>
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Controls Panel */}
            <section className="neha-neon-panel space-y-4 rounded-2xl p-4">
              {/* Free Gemini Smart Look */}
              <div className="space-y-2 rounded-xl border border-cyan-400/25 bg-[#070B1E]/60 p-3">
                <label className="text-xs font-semibold text-cyan-200">AI Smart Look (Free Gemini)</label>
                <div className="flex gap-2">
                  <input
                    value={editInstruction}
                    onChange={(e) => setEditInstruction(e.target.value)}
                    placeholder="e.g. Cinematic sunset warm glow…"
                    className="neha-3d-inset min-w-0 flex-1 rounded-lg px-2.5 py-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={suggestingEdit || !editInstruction.trim()}
                    onClick={handleSuggestEdit}
                    className="neha-3d-btn-accent inline-flex h-9 items-center gap-1 rounded-lg px-3 text-xs font-semibold disabled:opacity-50"
                  >
                    {suggestingEdit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                    <span>Apply</span>
                  </button>
                </div>
              </div>

              {/* Filter Presets */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-200">Filter Presets</p>
                <div className="flex flex-wrap gap-1.5">
                  {(['none', 'cinematic', 'vintage', 'bw', 'vivid', 'sunset', 'neon'] as FilterPreset[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setEditFilter(f)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold capitalize ${
                        editFilter === f ? 'neha-3d-btn-accent' : 'neha-3d-btn text-slate-200'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sliders */}
              <div className="space-y-2.5 text-xs">
                <label className="block">
                  <div className="flex justify-between text-slate-300">
                    <span>Brightness</span>
                    <span>{editBrightness}%</span>
                  </div>
                  <input type="range" min={50} max={180} value={editBrightness} onChange={(e) => setEditBrightness(Number(e.target.value))} className="w-full accent-cyan-400" />
                </label>
                <label className="block">
                  <div className="flex justify-between text-slate-300">
                    <span>Contrast</span>
                    <span>{editContrast}%</span>
                  </div>
                  <input type="range" min={50} max={180} value={editContrast} onChange={(e) => setEditContrast(Number(e.target.value))} className="w-full accent-cyan-400" />
                </label>
                <label className="block">
                  <div className="flex justify-between text-slate-300">
                    <span>Saturation</span>
                    <span>{editSaturation}%</span>
                  </div>
                  <input type="range" min={0} max={220} value={editSaturation} onChange={(e) => setEditSaturation(Number(e.target.value))} className="w-full accent-cyan-400" />
                </label>
                <label className="block">
                  <div className="flex justify-between text-slate-300">
                    <span>Blur</span>
                    <span>{editBlur}px</span>
                  </div>
                  <input type="range" min={0} max={10} value={editBlur} onChange={(e) => setEditBlur(Number(e.target.value))} className="w-full accent-cyan-400" />
                </label>
              </div>

              {/* Crop & Transform */}
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Crop className="h-3.5 w-3.5 text-cyan-300" />
                  <span>Crop &amp; Transform</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(['free', '1:1', '16:9', '9:16', '4:3'] as CropRatio[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setEditCrop(r)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${editCrop === r ? 'neha-3d-btn-accent' : 'neha-3d-btn'}`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => setEditRotation((r) => r - 90)} className="neha-3d-btn inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs"><RotateCcw className="h-3.5 w-3.5" />L</button>
                  <button type="button" onClick={() => setEditRotation((r) => r + 90)} className="neha-3d-btn inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs"><RotateCw className="h-3.5 w-3.5" />R</button>
                  <button type="button" onClick={() => setEditFlipH((v) => !v)} className="neha-3d-btn inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs"><FlipHorizontal className="h-3.5 w-3.5" />Flip</button>
                </div>
              </div>

              {/* Mask / Region Brush */}
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Brush className="h-3.5 w-3.5 text-fuchsia-300" />
                  <span>Region Mask Brush</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => setMaskMode(maskMode === 'blur' ? 'off' : 'blur')} className={`inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold ${maskMode === 'blur' ? 'neha-3d-btn-accent' : 'neha-3d-btn'}`}>
                    <Brush className="h-3.5 w-3.5" />Blur Brush
                  </button>
                  <button type="button" onClick={() => setMaskMode(maskMode === 'erase' ? 'off' : 'erase')} className={`inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold ${maskMode === 'erase' ? 'neha-3d-btn-accent' : 'neha-3d-btn'}`}>
                    <Eraser className="h-3.5 w-3.5" />Erase Spot
                  </button>
                  <button type="button" onClick={() => setMaskStrokes([])} className="neha-3d-btn inline-flex h-8 items-center rounded-lg px-2.5 text-xs">Clear Mask</button>
                </div>
                {maskMode !== 'off' ? (
                  <input type="range" min={10} max={70} value={maskBrushSize} onChange={(e) => setMaskBrushSize(Number(e.target.value))} className="w-full accent-fuchsia-400" />
                ) : null}
              </div>

              {/* Text Overlay */}
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Type className="h-3.5 w-3.5 text-amber-300" />
                  <span>Text Overlay</span>
                </p>
                <div className="flex gap-2">
                  <input
                    value={editTextOverlay}
                    onChange={(e) => setEditTextOverlay(e.target.value)}
                    placeholder="Add Hindi/English caption…"
                    className="neha-3d-inset min-w-0 flex-1 rounded-lg px-2.5 py-2 text-xs text-white"
                  />
                  <input type="color" value={editTextColor} onChange={(e) => setEditTextColor(e.target.value)} className="h-9 w-10 cursor-pointer rounded-lg border border-sky-400/30 bg-transparent" />
                </div>
              </div>
            </section>
          </div>
        ) : null}

        {/* SECTION 3: VIDEO MAKER */}
        {section === 'video_gen' ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="neha-neon-panel space-y-4 rounded-2xl p-4 sm:p-5">
              <div>
                <h2 className="font-display text-base font-bold text-white">Real Photo-to-Video Maker (.webm)</h2>
                <p className="mt-1 text-xs text-slate-300">
                  1–8 photos add karo — Ken Burns zoom/pan motion, captions aur smooth transitions ke saath real playable video export hota hai (100% offline!).
                </p>
              </div>

              <input
                ref={slideInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  handleAddSlides(e.target.files);
                  e.target.value = '';
                }}
              />

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => slideInputRef.current?.click()}
                  className="neha-3d-btn-cyan inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Add Photos ({slideImages.length}/8)</span>
                </button>
                <select value={vidAspect} onChange={(e) => setVidAspect(e.target.value as CropRatio)} className="neha-3d-inset rounded-xl px-2.5 py-2 text-xs text-white">
                  <option value="16:9">16:9 Landscape</option>
                  <option value="9:16">9:16 Vertical Short</option>
                  <option value="1:1">1:1 Square</option>
                </select>
                <select value={slideMotion} onChange={(e) => setSlideMotion(e.target.value as 'zoom_in' | 'zoom_out' | 'pan')} className="neha-3d-inset rounded-xl px-2.5 py-2 text-xs text-white">
                  <option value="zoom_in">Ken Burns Zoom In</option>
                  <option value="zoom_out">Zoom Out</option>
                  <option value="pan">Smooth Pan</option>
                </select>
                <select value={slideDurationSec} onChange={(e) => setSlideDurationSec(Number(e.target.value))} className="neha-3d-inset rounded-xl px-2.5 py-2 text-xs text-white">
                  <option value={2}>2s / slide</option>
                  <option value={3}>3s / slide</option>
                  <option value={4}>4s / slide</option>
                  <option value={5}>5s / slide</option>
                </select>
              </div>

              {slideImages.length > 0 ? (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {slideImages.map((s) => (
                    <div key={s.id} className="neha-3d-card overflow-hidden rounded-xl p-1.5">
                      <img src={s.dataUrl} alt="Slide" className="h-24 w-full rounded-lg object-cover" />
                      <input
                        value={s.caption}
                        onChange={(e) =>
                          setSlideImages((prev) =>
                            prev.map((x) => (x.id === s.id ? { ...x, caption: e.target.value } : x))
                          )
                        }
                        placeholder="Caption…"
                        className="mt-1.5 w-full rounded-md bg-[#050816] px-2 py-1 text-[11px] text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setSlideImages((prev) => prev.filter((x) => x.id !== s.id))}
                        className="mt-1 w-full rounded-md py-0.5 text-[10px] text-rose-300 hover:bg-rose-950/50"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}

              <button
                type="button"
                disabled={renderingSlides || slideImages.length === 0}
                onClick={handleExportSlideshowVideo}
                className="neha-3d-btn-accent inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl text-sm font-bold disabled:opacity-50"
              >
                {renderingSlides ? <Loader2 className="h-4 w-4 animate-spin" /> : <Film className="h-4 w-4" />}
                <span>{renderingSlides ? `Rendering Video… ${renderPct}%` : 'Render Real Video (.webm)'}</span>
              </button>

              {renderedVideoUrl ? (
                <div className="space-y-2">
                  <video src={renderedVideoUrl} controls className="max-h-64 w-full rounded-xl border border-sky-400/25 bg-black" />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => downloadDataUrl(renderedVideoUrl, 'neha-video.webm')} className="neha-3d-btn inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold">
                      <Download className="h-3.5 w-3.5" />Download WebM
                    </button>
                    <button type="button" onClick={() => handleShare(renderedVideoUrl, 'NEHA Video', 'video/webm')} className="neha-3d-btn inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold">
                      <Share2 className="h-3.5 w-3.5" />Share
                    </button>
                  </div>
                </div>
              ) : null}
            </section>

            {/* AI Storyboard Generator (Free Gemini) */}
            <section className="neha-neon-panel space-y-4 rounded-2xl p-4 sm:p-5">
              <div>
                <h2 className="font-display text-base font-bold text-white">AI Video Storyboard &amp; Prompt Director</h2>
                <p className="mt-1 text-xs text-slate-300">
                  Cloud text-to-video AI (`gemini-omni-1.2-flash`) requires a paid Gemini API key. Yahan se free-tier Gemini ke saath full 3-scene cinematic storyboard script banao!
                </p>
              </div>
              <textarea
                value={vidPrompt}
                onChange={(e) => setVidPrompt(e.target.value)}
                rows={3}
                placeholder="e.g. Baarish me glowing neon street par ek romantic cinematic reel…"
                className="neha-3d-inset w-full rounded-xl p-3 text-sm text-white placeholder:text-slate-500"
              />
              <select value={vidStyle} onChange={(e) => setVidStyle(e.target.value)} className="neha-3d-inset w-full rounded-xl px-3 py-2 text-xs text-white">
                <option>Cinematic Slow-Motion</option>
                <option>Realistic Vlog / Reel</option>
                <option>Anime Action Sequence</option>
                <option>Product Showcase Commercial</option>
                <option>Nature Timelapse</option>
              </select>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={enhancingVid || !vidPrompt.trim()}
                  onClick={handleEnhanceVideoPrompt}
                  className="neha-3d-btn-cyan inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl text-xs font-bold disabled:opacity-50"
                >
                  {enhancingVid ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                  <span>{enhancingVid ? 'Writing Script…' : '3-Scene Script (Free)'}</span>
                </button>
                <button
                  type="button"
                  disabled={generatingVid || (!vidPrompt.trim() && !vidScript.trim())}
                  onClick={handleGenerateAiVideo}
                  className="neha-3d-btn-accent inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl text-xs font-bold disabled:opacity-50"
                >
                  {generatingVid ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />}
                  <span>{generatingVid ? 'Generating Video…' : 'Generate AI Video (Single Key)'}</span>
                </button>
              </div>
              {generatedVidNotice ? (
                <div className="rounded-xl border border-sky-400/30 bg-sky-950/35 p-2.5 text-xs text-sky-100">
                  {generatedVidNotice}
                </div>
              ) : null}
              {generatedVidUrl ? (
                <div className="neha-3d-card space-y-2.5 rounded-xl p-3">
                  <video src={generatedVidUrl} controls className="max-h-72 w-full rounded-lg bg-[#030510]" />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => handleSaveDownload(generatedVidUrl, `neha-ai-video-${Date.now()}.mp4`, 'video/mp4')} className="neha-3d-btn inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs">
                      <Download className="h-3.5 w-3.5" />Save
                    </button>
                    <button type="button" onClick={() => handleShare(generatedVidUrl, 'NEHA AI Video', 'video/mp4')} className="neha-3d-btn inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs">
                      <Share2 className="h-3.5 w-3.5" />Share
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSendToChat(vidPrompt || 'Generated AI video', { kind: 'video', dataUrl: generatedVidUrl, title: 'AI Generated Video' });
                        onBack();
                      }}
                      className="neha-3d-btn-emerald inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold"
                    >
                      <Send className="h-3.5 w-3.5" />Chat
                    </button>
                  </div>
                </div>
              ) : null}
              {vidScript ? (
                <div className="neha-3d-card space-y-2 rounded-xl p-3">
                  <div className="flex justify-between">
                    <span className="text-[11px] font-semibold uppercase text-cyan-300">Storyboard Script</span>
                    <button type="button" onClick={() => copyText('vid_s', vidScript)} className="neha-3d-btn inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs">
                      {copiedKey === 'vid_s' ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedKey === 'vid_s' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <pre className="neha-scroll max-h-60 overflow-y-auto whitespace-pre-wrap text-xs text-slate-100">{vidScript}</pre>
                </div>
              ) : null}
            </section>
          </div>
        ) : null}

        {/* SECTION 4: VIDEO EDITOR */}
        {section === 'video_edit' ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.2fr_0.9fr]">
            <section className="neha-neon-panel space-y-3 rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-white">Real Video Editor (Offline Export)</h2>
                <input
                  ref={veFileRef}
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => {
                    handleLoadEditVideo(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => veFileRef.current?.click()}
                  className="neha-3d-btn-cyan inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Import Video</span>
                </button>
              </div>

              {!veSrcUrl ? (
                <div className="flex min-h-[280px] flex-col items-center justify-center rounded-2xl border border-dashed border-sky-400/35 bg-[#070B1E]/60 p-6 text-center">
                  <Video className="mb-3 h-10 w-10 text-fuchsia-300/80" />
                  <p className="text-sm font-semibold text-white">Import a video to trim, crop, rotate &amp; style</p>
                  <p className="mt-1 text-xs text-slate-400">
                    Supports slow-mo / time-lapse speed, 9:16 vertical short crop, color filters, captions &amp; real WebM export.
                  </p>
                </div>
              ) : (
                <>
                  <video
                    ref={veVideoRef}
                    src={veSrcUrl}
                    controls
                    muted={veMute}
                    onLoadedMetadata={(e) => {
                      const d = e.currentTarget.duration || 0;
                      setVeDuration(d);
                      setVeTrimEnd(Number(d.toFixed(1)));
                    }}
                    style={{
                      filter: computeCssFilter(veBrightness, veContrast, veSaturation, 0, veFilter),
                      transform: `rotate(${veRotation}deg)`,
                    }}
                    className="max-h-[360px] w-full rounded-xl border border-sky-400/25 bg-black"
                  />
                  {veOutputUrl ? (
                    <div className="space-y-2 rounded-xl border border-emerald-400/35 bg-emerald-950/25 p-3">
                      <p className="text-xs font-semibold text-emerald-200">Exported Video Ready</p>
                      <video src={veOutputUrl} controls className="max-h-56 w-full rounded-lg bg-black" />
                      <div className="flex gap-2">
                        <button type="button" onClick={() => downloadDataUrl(veOutputUrl, `edited-${veSrcName}.webm`)} className="neha-3d-btn inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"><Download className="h-3.5 w-3.5" />Download</button>
                        <button type="button" onClick={() => handleShare(veOutputUrl, veSrcName, 'video/webm')} className="neha-3d-btn inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"><Share2 className="h-3.5 w-3.5" />Share</button>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </section>

            <section className="neha-neon-panel space-y-3.5 rounded-2xl p-4 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-slate-300">Trim Start (s)</span>
                  <input type="number" min={0} max={Math.max(0, veTrimEnd - 0.5)} step={0.5} value={veTrimStart} onChange={(e) => setVeTrimStart(Number(e.target.value))} className="neha-3d-inset w-full rounded-lg px-2.5 py-1.5 text-white" />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-300">Trim End ({veDuration.toFixed(1)}s)</span>
                  <input type="number" min={veTrimStart + 0.5} max={Math.max(1, veDuration)} step={0.5} value={veTrimEnd} onChange={(e) => setVeTrimEnd(Number(e.target.value))} className="neha-3d-inset w-full rounded-lg px-2.5 py-1.5 text-white" />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-300">Speed</span>
                  <select value={veSpeed} onChange={(e) => setVeSpeed(Number(e.target.value))} className="neha-3d-inset w-full rounded-lg px-2 py-1.5 text-white">
                    <option value={0.5}>0.5x Slow-Mo</option>
                    <option value={0.75}>0.75x</option>
                    <option value={1}>1.0x Normal</option>
                    <option value={1.5}>1.5x Fast</option>
                    <option value={2}>2.0x Time-lapse</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-300">Crop Ratio</span>
                  <select value={veCrop} onChange={(e) => setVeCrop(e.target.value as CropRatio)} className="neha-3d-inset w-full rounded-lg px-2 py-1.5 text-white">
                    <option value="free">Original</option>
                    <option value="9:16">9:16 Vertical Short</option>
                    <option value="16:9">16:9 Landscape</option>
                    <option value="1:1">1:1 Square</option>
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setVeRotation((r) => (r + 90) % 360)} className="neha-3d-btn inline-flex h-8 items-center gap-1 rounded-lg px-2.5"><RotateCw className="h-3.5 w-3.5" />Rotate ({veRotation}°)</button>
                <button type="button" onClick={() => setVeMute((v) => !v)} className={`inline-flex h-8 items-center rounded-lg px-2.5 font-semibold ${veMute ? 'neha-3d-btn-danger' : 'neha-3d-btn'}`}>{veMute ? 'Muted' : 'Audio ON'}</button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['none', 'cinematic', 'vintage', 'bw', 'vivid', 'sunset', 'neon'] as FilterPreset[]).map((f) => (
                  <button key={f} type="button" onClick={() => setVeFilter(f)} className={`rounded-lg px-2 py-1 text-[11px] capitalize ${veFilter === f ? 'neha-3d-btn-accent' : 'neha-3d-btn'}`}>{f}</button>
                ))}
              </div>
              <label className="block">
                <div className="flex justify-between text-slate-300"><span>Brightness</span><span>{veBrightness}%</span></div>
                <input type="range" min={50} max={180} value={veBrightness} onChange={(e) => setVeBrightness(Number(e.target.value))} className="w-full accent-cyan-400" />
              </label>
              <label className="block">
                <div className="flex justify-between text-slate-300"><span>Contrast</span><span>{veContrast}%</span></div>
                <input type="range" min={50} max={180} value={veContrast} onChange={(e) => setVeContrast(Number(e.target.value))} className="w-full accent-cyan-400" />
              </label>
              <label className="block">
                <div className="flex justify-between text-slate-300"><span>Saturation</span><span>{veSaturation}%</span></div>
                <input type="range" min={0} max={220} value={veSaturation} onChange={(e) => setVeSaturation(Number(e.target.value))} className="w-full accent-cyan-400" />
              </label>
              <input
                value={veCaption}
                onChange={(e) => setVeCaption(e.target.value)}
                placeholder="Subtitle / Caption overlay (Hindi/English)…"
                className="neha-3d-inset w-full rounded-lg px-3 py-2 text-xs text-white"
              />
              <button
                type="button"
                disabled={veExporting || !veSrcUrl}
                onClick={handleExportEditedVideo}
                className="neha-3d-btn-accent inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl text-sm font-bold disabled:opacity-50"
              >
                {veExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scissors className="h-4 w-4" />}
                <span>{veExporting ? `Exporting… ${veExportPct}%` : 'Export Edited Video (.webm)'}</span>
              </button>
            </section>
          </div>
        ) : null}

        {/* SECTION 5: MEDIA LIBRARY */}
        {section === 'library' ? (
          <section className="neha-neon-panel space-y-4 rounded-2xl p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={libSearch}
                  onChange={(e) => setLibSearch(e.target.value)}
                  placeholder="Search saved media & prompts…"
                  className="neha-3d-inset w-full rounded-xl py-2 pl-9 pr-3 text-xs text-white"
                />
              </div>
              <select
                value={libFilter}
                onChange={(e) => setLibFilter(e.target.value as 'all' | MediaLibraryCategory)}
                className="neha-3d-inset rounded-xl px-3 py-2 text-xs text-white"
              >
                <option value="all">All Media ({library.length})</option>
                <option value="generated_image">Created Images</option>
                <option value="edited_image">Edited Images</option>
                <option value="generated_video">Created Videos</option>
                <option value="edited_video">Edited Videos</option>
                <option value="prompt">Saved Prompts</option>
              </select>
            </div>

            {filteredLibrary.length === 0 ? (
              <div className="flex min-h-[200px] flex-col items-center justify-center text-center text-slate-400">
                <FolderOpen className="mb-2 h-9 w-9 text-cyan-300/60" />
                <p className="text-sm">No saved media yet. Create graphics, edit photos, or export videos!</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredLibrary.map((item) => {
                  const isVideo = item.mimeType.startsWith('video/');
                  const isPrompt = item.category === 'prompt';
                  return (
                    <div key={item.id} className="neha-3d-card flex flex-col gap-2 rounded-xl p-3">
                      {isPrompt ? (
                        <div className="h-32 overflow-y-auto rounded-lg bg-[#050816] p-2.5 text-xs text-cyan-100">
                          {item.dataUrl}
                        </div>
                      ) : isVideo ? (
                        <button type="button" onClick={() => setViewerVideo(item)} className="relative h-32 w-full overflow-hidden rounded-lg bg-black">
                          <video src={item.dataUrl} className="h-full w-full object-cover" />
                          <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white">
                            <Maximize2 className="h-6 w-6" />
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setViewerImage(item);
                            setViewerZoom(1);
                            setViewerShowOrig(false);
                          }}
                          className="h-32 w-full overflow-hidden rounded-lg bg-[#050816]"
                        >
                          <img src={item.dataUrl} alt={item.title} className="h-full w-full object-cover" />
                        </button>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {renamingId === item.id ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                value={renamingText}
                                onChange={(e) => setRenamingText(e.target.value)}
                                className="neha-3d-inset min-w-0 flex-1 rounded-lg px-2 py-1 text-xs text-white"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  if (renamingText.trim()) {
                                    await renameMediaItem(item.id, renamingText.trim());
                                    await refreshLibrary();
                                  }
                                  setRenamingId(null);
                                }}
                                className="neha-3d-btn-cyan rounded-lg px-2 py-1 text-[10px] font-bold"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <>
                              <p className="truncate text-xs font-semibold text-white">{item.title}</p>
                              <p className="text-[10px] text-slate-400">{item.provider}</p>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {isPrompt ? (
                          <button type="button" onClick={() => copyText(item.id, item.dataUrl)} className="neha-3d-btn inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px]">
                            <Copy className="h-3 w-3" />{copiedKey === item.id ? 'Copied' : 'Copy'}
                          </button>
                        ) : (
                          <>
                            <button type="button" onClick={() => downloadDataUrl(item.dataUrl, item.title)} className="neha-3d-btn inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px]"><Download className="h-3 w-3" />Save</button>
                            <button type="button" onClick={() => handleShare(item.dataUrl, item.title, item.mimeType)} className="neha-3d-btn inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px]"><Share2 className="h-3 w-3" />Share</button>
                            {!isVideo ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditSourceUrl(item.dataUrl);
                                  setEditSourceName(item.title);
                                  setSection('image_edit');
                                }}
                                className="neha-3d-btn inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px]"
                              >
                                <Sliders className="h-3 w-3" />Edit
                              </button>
                            ) : null}
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(item.id);
                            setRenamingText(item.title);
                          }}
                          className="neha-3d-btn inline-flex h-7 items-center rounded-lg px-2 text-[11px]"
                        >
                          Rename
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteMediaItem(item.id);
                            await refreshLibrary();
                          }}
                          className="neha-3d-btn-danger inline-flex h-7 w-7 items-center justify-center rounded-lg"
                          aria-label="Delete item"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}
      </div>

      {/* Full-Screen Image Viewer */}
      {viewerImage ? (
        <div className="fixed inset-0 z-[95] flex flex-col bg-[#030510]/96 p-4 backdrop-blur-md">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="truncate text-sm font-bold text-white">{viewerImage.title}</p>
            <div className="flex flex-wrap items-center gap-2">
              {viewerImage.originalDataUrl ? (
                <button
                  type="button"
                  onClick={() => setViewerShowOrig((v) => !v)}
                  className="neha-3d-btn inline-flex h-9 items-center rounded-xl px-3 text-xs font-semibold"
                >
                  {viewerShowOrig ? 'Show Edited' : 'Show Original'}
                </button>
              ) : null}
              <button type="button" onClick={() => setViewerZoom((z) => Math.max(0.5, z - 0.25))} className="neha-3d-btn inline-flex h-9 w-9 items-center justify-center rounded-xl"><ZoomOut className="h-4 w-4" /></button>
              <button type="button" onClick={() => setViewerZoom((z) => Math.min(3.5, z + 0.25))} className="neha-3d-btn inline-flex h-9 w-9 items-center justify-center rounded-xl"><ZoomIn className="h-4 w-4" /></button>
              <button type="button" onClick={() => downloadDataUrl(viewerImage.dataUrl, viewerImage.title)} className="neha-3d-btn-cyan inline-flex h-9 items-center gap-1 rounded-xl px-3 text-xs font-semibold"><Download className="h-4 w-4" />Save</button>
              <button type="button" onClick={() => setViewerImage(null)} className="neha-3d-btn inline-flex h-9 w-9 items-center justify-center rounded-xl"><X className="h-4 w-4" /></button>
            </div>
          </div>
          <div className="flex flex-1 items-center justify-center overflow-auto">
            <img
              src={viewerShowOrig && viewerImage.originalDataUrl ? viewerImage.originalDataUrl : viewerImage.dataUrl}
              alt={viewerImage.title}
              style={{ transform: `scale(${viewerZoom})`, transformOrigin: 'center center' }}
              className="max-h-full max-w-full rounded-xl object-contain transition-transform"
            />
          </div>
        </div>
      ) : null}

      {/* Full-Screen Video Player */}
      {viewerVideo ? (
        <div className="fixed inset-0 z-[95] flex flex-col bg-[#030510]/96 p-4 backdrop-blur-md">
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="truncate text-sm font-bold text-white">{viewerVideo.title}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => downloadDataUrl(viewerVideo.dataUrl, viewerVideo.title)} className="neha-3d-btn-cyan inline-flex h-9 items-center gap-1 rounded-xl px-3 text-xs font-semibold"><Download className="h-4 w-4" />Save</button>
              <button type="button" onClick={() => setViewerVideo(null)} className="neha-3d-btn inline-flex h-9 w-9 items-center justify-center rounded-xl"><X className="h-4 w-4" /></button>
            </div>
          </div>
          <div className="flex flex-1 items-center justify-center">
            <video src={viewerVideo.dataUrl} controls autoPlay className="max-h-[82vh] max-w-full rounded-xl bg-black" />
          </div>
        </div>
      ) : null}
    </div>
  );
}
