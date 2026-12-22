import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ShieldAlert, ShieldCheck, Volume2 } from 'lucide-react';
import { startIntruderAlarm, stopIntruderAlarm } from '../utils/audioChime';
import { makeId } from '../utils/storage';
import type { IntruderCapture, TouchGuardSettings } from '../types';

interface TouchGuardOverlayProps {
  active: boolean;
  settings: TouchGuardSettings;
  onUnlock: (hadAlert: boolean) => void;
  onIntruderDetected: (capture: IntruderCapture) => void;
}

const HOLD_DURATION_MS = 1400;

export function TouchGuardOverlay({
  active,
  settings,
  onUnlock,
  onIntruderDetected,
}: TouchGuardOverlayProps) {
  const [progress, setProgress] = useState(0);
  const [alarmRinging, setAlarmRinging] = useState(false);
  const [capturingPhoto, setCapturingPhoto] = useState(false);
  const [alertMessage, setAlertMessage] = useState('');
  const [touchCount, setTouchCount] = useState(0);

  const timerRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);
  const lastCaptureAtRef = useRef<number>(0);
  const hadAlertRef = useRef<boolean>(false);

  const stopHold = useCallback(() => {
    if (timerRef.current !== null) {
      window.cancelAnimationFrame(timerRef.current);
      timerRef.current = null;
    }
    setProgress(0);
  }, []);

  useEffect(() => {
    if (!active) {
      stopHold();
      stopIntruderAlarm();
      setAlarmRinging(false);
      setCapturingPhoto(false);
      setAlertMessage('');
      setTouchCount(0);
      hadAlertRef.current = false;
    }
    return () => {
      stopHold();
      stopIntruderAlarm();
    };
  }, [active, stopHold]);

  const captureFrontCameraPhoto = useCallback(async (reason: string) => {
    // Throttle snapshots to at most once every 4 seconds
    const now = Date.now();
    if (now - lastCaptureAtRef.current < 4000) return;
    lastCaptureAtRef.current = now;

    const timestamp = new Date().toLocaleString();

    if (!settings.cameraCaptureEnabled || !navigator.mediaDevices?.getUserMedia) {
      onIntruderDetected({ id: makeId('int'), timestamp, reason });
      return;
    }

    setCapturingPhoto(true);
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 } },
        audio: false,
      });

      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;

      await new Promise<void>((resolve) => {
        video.onloadedmetadata = () => {
          video.play().then(() => resolve()).catch(() => resolve());
        };
        window.setTimeout(resolve, 1200);
      });

      // Give camera sensor a short beat to adjust exposure
      await new Promise((r) => window.setTimeout(r, 380));

      const w = video.videoWidth || 480;
      const h = video.videoHeight || 360;
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(w, 480);
      canvas.height = Math.round((canvas.width / w) * h);
      const ctx = canvas.getContext('2d');
      let photoDataUrl: string | undefined;
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        photoDataUrl = canvas.toDataURL('image/jpeg', 0.72);
      }

      onIntruderDetected({
        id: makeId('int'),
        timestamp,
        reason,
        photoDataUrl,
      });
    } catch {
      onIntruderDetected({
        id: makeId('int'),
        timestamp,
        reason: `${reason} (Camera unavailable or denied)`,
      });
    } finally {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      setCapturingPhoto(false);
    }
  }, [onIntruderDetected, settings.cameraCaptureEnabled]);

  const triggerIntruderAlert = useCallback(
    (reason: string) => {
      hadAlertRef.current = true;
      setTouchCount((c) => c + 1);
      setAlertMessage(reason);

      if (settings.alarmEnabled) {
        startIntruderAlarm();
        setAlarmRinging(true);
      }

      void captureFrontCameraPhoto(reason);
    },
    [captureFrontCameraPhoto, settings.alarmEnabled]
  );

  const handleBackdropTouch = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-unlock-control="true"]')) return;
    triggerIntruderAlert('Unauthorized screen touch detected');
  };

  const startHold = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    stopHold();
    startRef.current = performance.now();
    const tick = (now: number) => {
      const elapsed = now - startRef.current;
      const pct = Math.min(1, elapsed / HOLD_DURATION_MS);
      setProgress(pct);
      if (pct >= 1) {
        stopHold();
        stopIntruderAlarm();
        const triggered = hadAlertRef.current;
        setAlarmRinging(false);
        onUnlock(triggered);
        return;
      }
      timerRef.current = window.requestAnimationFrame(tick);
    };
    timerRef.current = window.requestAnimationFrame(tick);
  };

  const handleCancelHold = () => {
    if (progress > 0.05 && progress < 1) {
      triggerIntruderAlert('Failed unlock attempt');
    }
    stopHold();
  };

  if (!active) return null;

  return (
    <div
      onPointerDown={handleBackdropTouch}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center px-6 text-center backdrop-blur-md select-none transition-colors duration-200 ${
        alarmRinging ? 'bg-[#2A0515]/95' : 'bg-[#040512]/94'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Touch Guard active"
    >
      {alarmRinging ? (
        <ShieldAlert className="h-14 w-14 animate-pulse text-rose-400 drop-shadow-[0_0_22px_rgba(251,113,133,0.9)]" />
      ) : (
        <ShieldCheck className="h-14 w-14 text-fuchsia-300 drop-shadow-[0_0_16px_rgba(232,121,249,0.75)]" />
      )}

      <h2 className="font-display neha-title-glow mt-4 text-2xl font-semibold text-white sm:text-3xl">
        {alarmRinging ? 'Intruder Alert!' : 'Touch Guard Active'}
      </h2>

      <p className="mt-2 max-w-sm text-sm text-slate-200">
        {alarmRinging
          ? `${alertMessage || 'Unauthorized touch detected'} (${touchCount}). Hold below to silence alarm and unlock.`
          : 'Do not touch this phone. Unauthorized touches trigger the alert alarm and photo capture.'}
      </p>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-4 text-xs text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <Volume2 className="h-3.5 w-3.5 text-cyan-300" />
          <span>Alarm: {settings.alarmEnabled ? (alarmRinging ? 'Ringing' : 'Armed') : 'Off'}</span>
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1.5">
          <Camera className={`h-3.5 w-3.5 ${capturingPhoto ? 'text-rose-400 animate-pulse' : 'text-fuchsia-300'}`} />
          <span>
            Camera: {settings.cameraCaptureEnabled ? (capturingPhoto ? 'Capturing photo…' : 'Armed') : 'Off'}
          </span>
        </span>
      </div>

      <button
        type="button"
        data-unlock-control="true"
        onPointerDown={startHold}
        onPointerUp={handleCancelHold}
        onPointerLeave={handleCancelHold}
        onPointerCancel={handleCancelHold}
        className={`relative mt-8 flex min-h-[56px] min-w-[230px] items-center justify-center overflow-hidden rounded-full border px-8 text-sm font-semibold text-white touch-none ${
          alarmRinging
            ? 'border-rose-400/80 bg-[#1B0610] shadow-[0_0_28px_rgba(244,63,94,0.45)]'
            : 'border-fuchsia-400/60 bg-[#0A0E26] shadow-[0_0_24px_rgba(168,85,247,0.35)]'
        }`}
      >
        <span
          className="absolute inset-y-0 left-0 bg-gradient-to-r from-fuchsia-500/60 to-cyan-400/60 transition-none"
          style={{ width: `${Math.round(progress * 100)}%` }}
          aria-hidden="true"
        />
        <span className="relative z-10">
          {alarmRinging ? 'Hold to stop alarm & unlock' : 'Hold to unlock'}
        </span>
      </button>
    </div>
  );
}
