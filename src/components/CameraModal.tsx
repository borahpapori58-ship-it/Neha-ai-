import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Download, RefreshCw, Sparkles, X } from 'lucide-react';
import type { FileAttachmentPayload } from '../types';

interface CameraModalProps {
  open: boolean;
  initialFacing?: 'user' | 'environment';
  onClose: () => void;
  onAnalyzePhoto: (prompt: string, attachment: FileAttachmentPayload) => void;
}

export function CameraModal({
  open,
  initialFacing = 'environment',
  onClose,
  onAnalyzePhoto,
}: CameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>(initialFacing);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'user' | 'environment') => {
      stopStream();
      setError(null);
      setStarting(true);

      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera is not supported in this browser.');
        setStarting(false);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: mode } },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        setError(
          'Camera access was blocked or unavailable. Please allow Camera permission in your browser settings and try again.'
        );
      } finally {
        setStarting(false);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      setCapturedUrl(null);
      setError(null);
      return;
    }
    setFacing(initialFacing);
    setCapturedUrl(null);
    void startCamera(initialFacing);
    return () => stopStream();
  }, [open, initialFacing, startCamera, stopStream]);

  if (!open) return null;

  const handleFlip = () => {
    const next = facing === 'user' ? 'environment' : 'user';
    setFacing(next);
    setCapturedUrl(null);
    void startCamera(next);
  };

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    setCapturedUrl(dataUrl);
  };

  const handleDownload = () => {
    if (!capturedUrl) return;
    const a = document.createElement('a');
    a.href = capturedUrl;
    a.download = `neha-photo-${Date.now()}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleAskNeha = () => {
    if (!capturedUrl) return;
    const base64Data = capturedUrl.split(',')[1] || '';
    const attachment: FileAttachmentPayload = {
      name: `neha-camera-${Date.now()}.jpg`,
      mimeType: 'image/jpeg',
      base64Data,
      sizeLabel: `${Math.round((base64Data.length * 0.75) / 1024)} KB`,
    };
    stopStream();
    onClose();
    onAnalyzePhoto('Please describe what you see in this photo.', attachment);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="NEHA Camera"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#040511]/90 p-4 backdrop-blur-md"
    >
      <div className="neha-neon-panel flex w-full max-w-lg flex-col overflow-hidden rounded-3xl">
        <div className="flex items-center justify-between border-b border-sky-400/25 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500 animate-pulse" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-white">
              Camera {capturedUrl ? 'Preview' : 'Live'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            aria-label="Close camera"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative flex aspect-[4/3] w-full items-center justify-center bg-black">
          {error ? (
            <p className="max-w-xs px-4 text-center text-sm text-rose-200">{error}</p>
          ) : capturedUrl ? (
            <img
              src={capturedUrl}
              alt="Captured photo preview"
              className="h-full w-full object-contain"
            />
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              {starting ? (
                <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-sm text-sky-200">
                  Starting camera…
                </div>
              ) : null}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 border-t border-sky-400/25 bg-[#06091A] px-4 py-4">
          {capturedUrl ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setCapturedUrl(null);
                  void startCamera(facing);
                }}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-600/70 px-4 text-sm font-medium text-slate-200 hover:bg-slate-800"
              >
                <RefreshCw className="h-4 w-4" />
                Retake
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-sky-400/50 bg-sky-500/15 px-4 text-sm font-medium text-sky-200 hover:bg-sky-500/25"
              >
                <Download className="h-4 w-4" />
                Save Photo
              </button>
              <button
                type="button"
                onClick={handleAskNeha}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-gradient-to-r from-fuchsia-600 to-sky-500 px-4 text-sm font-semibold text-white hover:opacity-95"
              >
                <Sparkles className="h-4 w-4" />
                Ask Neha
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleFlip}
                disabled={Boolean(error)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-sky-400/35 px-4 text-sm text-sky-200 hover:bg-sky-500/15 disabled:opacity-40"
              >
                <RefreshCw className="h-4 w-4" />
                Flip
              </button>
              <button
                type="button"
                onClick={handleCapture}
                disabled={Boolean(error) || starting}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-gradient-to-r from-fuchsia-600 to-sky-500 px-7 text-sm font-bold text-white shadow-lg hover:brightness-110 disabled:opacity-40"
              >
                <Camera className="h-5 w-5" />
                Capture
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
