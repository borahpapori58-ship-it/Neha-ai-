import type { OwnerVoiceProfile } from '../types';

export interface LiveVoiceSample {
  avgPitchHz: number;
  spectralCentroid: number;
  zcr: number;
  bands: number[];
}

function estimatePitchAutocorrelation(buffer: Float32Array, sampleRate: number): number {
  const size = buffer.length;
  let rms = 0;
  for (let i = 0; i < size; i++) rms += buffer[i] * buffer[i];
  rms = Math.sqrt(rms / size);
  if (rms < 0.015) return 0; // silence / background noise

  const minLag = Math.floor(sampleRate / 420); // ~420 Hz max human voice fundamental
  const maxLag = Math.floor(sampleRate / 65); // ~65 Hz min human voice fundamental
  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= Math.min(maxLag, size - 1); lag++) {
    let corr = 0;
    let norm = 0;
    for (let i = 0; i < size - lag; i++) {
      corr += buffer[i] * buffer[i + lag];
      norm += buffer[i] * buffer[i];
    }
    const val = norm > 0 ? corr / norm : 0;
    if (val > bestCorr) {
      bestCorr = val;
      bestLag = lag;
    }
  }

  if (bestLag > 0 && bestCorr > 0.42) {
    return sampleRate / bestLag;
  }
  return 0;
}

export function extractVoiceFeatures(
  timeData: Float32Array,
  freqData: Uint8Array,
  sampleRate: number
): LiveVoiceSample | null {
  let rms = 0;
  let zcrCount = 0;
  for (let i = 0; i < timeData.length; i++) {
    rms += timeData[i] * timeData[i];
    if (i > 0 && ((timeData[i] >= 0 && timeData[i - 1] < 0) || (timeData[i] < 0 && timeData[i - 1] >= 0))) {
      zcrCount += 1;
    }
  }
  rms = Math.sqrt(rms / timeData.length);
  if (rms < 0.018) return null; // ignore quiet background

  const pitch = estimatePitchAutocorrelation(timeData, sampleRate);
  if (pitch === 0) return null;

  let weightedFreq = 0;
  let totalMag = 0;
  for (let i = 0; i < freqData.length; i++) {
    const mag = freqData[i];
    weightedFreq += mag * ((i * sampleRate) / (2 * freqData.length));
    totalMag += mag;
  }
  const centroid = totalMag > 0 ? weightedFreq / totalMag : 0;

  // 8 normalized frequency bands from 80Hz to 4000Hz
  const bands: number[] = [];
  const edgesHz = [80, 180, 320, 520, 820, 1300, 2000, 3000, 4200];
  let bandSum = 0;
  for (let b = 0; b < 8; b++) {
    const loIdx = Math.max(0, Math.floor((edgesHz[b] / (sampleRate / 2)) * freqData.length));
    const hiIdx = Math.min(freqData.length - 1, Math.ceil((edgesHz[b + 1] / (sampleRate / 2)) * freqData.length));
    let acc = 0;
    let cnt = 0;
    for (let k = loIdx; k <= hiIdx; k++) {
      acc += freqData[k];
      cnt += 1;
    }
    const avg = cnt > 0 ? acc / cnt : 0;
    bands.push(avg);
    bandSum += avg;
  }
  const normBands = bands.map((v) => (bandSum > 0 ? v / bandSum : 0));

  return {
    avgPitchHz: pitch,
    spectralCentroid: centroid,
    zcr: zcrCount / timeData.length,
    bands: normBands,
  };
}

export function compareVoiceToOwner(
  sample: LiveVoiceSample,
  owner: OwnerVoiceProfile
): number {
  if (!owner.bands.length || sample.bands.length !== owner.bands.length) return 0;

  // Cosine similarity across 8 speech formant energy bands
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < sample.bands.length; i++) {
    dot += sample.bands[i] * owner.bands[i];
    magA += sample.bands[i] * sample.bands[i];
    magB += owner.bands[i] * owner.bands[i];
  }
  const bandSim = magA > 0 && magB > 0 ? dot / (Math.sqrt(magA) * Math.sqrt(magB)) : 0;

  // Pitch proximity (generous tolerance for natural intonation shifts)
  const pitchDiffRatio = Math.abs(sample.avgPitchHz - owner.avgPitchHz) / Math.max(80, owner.avgPitchHz);
  const pitchSim = Math.max(0, 1 - pitchDiffRatio / 0.55);

  // Spectral centroid proximity
  const centDiff = Math.abs(sample.spectralCentroid - owner.spectralCentroid) / Math.max(400, owner.spectralCentroid);
  const centSim = Math.max(0, 1 - centDiff / 0.7);

  return bandSim * 0.5 + pitchSim * 0.35 + centSim * 0.15;
}

/**
 * Records a short ~3.5s mic enrollment clip and builds an approximate
 * local acoustic voice profile (never leaves this device).
 */
export async function enrollOwnerVoice(
  onProgress: (pct: number) => void
): Promise<OwnerVoiceProfile> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone access is not available in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  });

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('Web Audio API is unavailable in this browser.');
  }

  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }

  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);

  const timeData = new Float32Array(analyser.fftSize);
  const freqData = new Uint8Array(analyser.frequencyBinCount);
  const samples: LiveVoiceSample[] = [];
  const durationMs = 3500;
  const start = performance.now();

  try {
    await new Promise<void>((resolve) => {
      const tick = () => {
        const elapsed = performance.now() - start;
        onProgress(Math.min(100, Math.round((elapsed / durationMs) * 100)));
        analyser.getFloatTimeDomainData(timeData);
        analyser.getByteFrequencyData(freqData);
        const feat = extractVoiceFeatures(timeData, freqData, ctx.sampleRate);
        if (feat) samples.push(feat);
        if (elapsed >= durationMs) {
          resolve();
          return;
        }
        window.requestAnimationFrame(tick);
      };
      tick();
    });
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => {});
  }

  if (samples.length < 4) {
    throw new Error('Could not hear enough clear speech. Please speak steadily closer to your microphone.');
  }

  const avgPitchHz = samples.reduce((s, x) => s + x.avgPitchHz, 0) / samples.length;
  const spectralCentroid = samples.reduce((s, x) => s + x.spectralCentroid, 0) / samples.length;
  const zcr = samples.reduce((s, x) => s + x.zcr, 0) / samples.length;
  const bands = Array(8).fill(0);
  for (const smp of samples) {
    for (let i = 0; i < 8; i++) bands[i] += smp.bands[i];
  }
  const avgBands = bands.map((v) => v / samples.length);

  return {
    enrolledAt: new Date().toLocaleString(),
    avgPitchHz: Math.round(avgPitchHz),
    spectralCentroid: Math.round(spectralCentroid),
    zcr,
    bands: avgBands,
  };
}
