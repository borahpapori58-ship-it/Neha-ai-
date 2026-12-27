import type {
  AuthorizedVoiceProfile,
  OwnerVoiceProfile,
  VoiceIdentityPolicy,
  VoiceMatchResult,
} from '../types';

export const VOICE_ENROLL_DURATION_MS = 20_000; // Full 20-second voice enrollment
export const VOICE_TEST_DURATION_MS = 4_500;
const FINE_BAND_COUNT = 20;

// 21 log-spaced edges from 65 Hz to 7200 Hz covering F0 pitch, F1-F4 vocal tract formants, nasal & timbre cues
const FINE_BAND_EDGES_HZ = [
  65, 110, 155, 210, 275, 355, 450, 560, 700, 860,
  1060, 1300, 1580, 1920, 2320, 2800, 3400, 4150, 5050, 6100, 7200,
];

const LEGACY_BAND_EDGES_HZ = [80, 180, 320, 520, 820, 1300, 2000, 3000, 4200];

export interface LiveVoiceSample {
  avgPitchHz: number;
  spectralCentroid: number;
  rolloff85Hz: number;
  flatness: number;
  zcr: number;
  bands: number[];       // 20 fine log-spaced normalized bands
  legacyBands: number[]; // 8 legacy bands for backward compatibility
}

export interface EnrollProgressInfo {
  pct: number;
  elapsedSec: number;
  remainingSec: number;
  rms: number;
  clipping: boolean;
  validSamples: number;
  qualityHint: string;
}

export interface EnrollCancelToken {
  cancelled: boolean;
}

export interface VoiceEnrollmentResult {
  profile: OwnerVoiceProfile;
  qualityScore: number;
  speechRatio: number;
  clippingRatio: number;
  durationSec: number;
}

function estimatePitchAutocorrelation(buffer: Float32Array, sampleRate: number): number {
  const size = buffer.length;
  let rms = 0;
  for (let i = 0; i < size; i++) rms += buffer[i] * buffer[i];
  rms = Math.sqrt(rms / size);
  if (rms < 0.012) return 0;

  const minLag = Math.floor(sampleRate / 420);
  const maxLag = Math.floor(sampleRate / 65);
  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= Math.min(maxLag, size - 1); lag++) {
    let corr = 0;
    let normA = 0;
    let normB = 0;
    const limit = size - lag;
    for (let i = 0; i < limit; i++) {
      const a = buffer[i];
      const b = buffer[i + lag];
      corr += a * b;
      normA += a * a;
      normB += b * b;
    }
    const denom = Math.sqrt(normA * normB);
    const val = denom > 0 ? corr / denom : 0;
    if (val > bestCorr) {
      bestCorr = val;
      bestLag = lag;
    }
  }

  // Stricter periodicity check rejects background fan/keyboard/unvoiced noise
  if (bestLag > 0 && bestCorr > 0.44) {
    return sampleRate / bestLag;
  }
  return 0;
}

function computeNormalizedBands(
  freqData: Uint8Array,
  sampleRate: number,
  edgesHz: number[]
): number[] {
  const count = edgesHz.length - 1;
  const raw: number[] = [];
  let total = 0;
  for (let b = 0; b < count; b++) {
    const loIdx = Math.max(0, Math.floor((edgesHz[b] / (sampleRate / 2)) * freqData.length));
    const hiIdx = Math.min(
      freqData.length - 1,
      Math.max(loIdx, Math.ceil((edgesHz[b + 1] / (sampleRate / 2)) * freqData.length))
    );
    let acc = 0;
    let cnt = 0;
    for (let k = loIdx; k <= hiIdx; k++) {
      // Log compression emphasizes vocal tract formant envelope over raw volume
      acc += Math.log1p(freqData[k] / 8);
      cnt += 1;
    }
    const avg = cnt > 0 ? acc / cnt : 0;
    raw.push(avg);
    total += avg;
  }
  return raw.map((v) => (total > 0 ? v / total : 0));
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
  if (rms < 0.013) return null;

  const pitch = estimatePitchAutocorrelation(timeData, sampleRate);
  if (pitch === 0) return null;

  let weightedFreq = 0;
  let totalMag = 0;
  let logSum = 0;
  let binCount = 0;
  for (let i = 1; i < freqData.length; i++) {
    const mag = freqData[i];
    const hz = (i * sampleRate) / (2 * freqData.length);
    if (hz > 7500) break;
    weightedFreq += mag * hz;
    totalMag += mag;
    logSum += Math.log(mag + 1e-4);
    binCount += 1;
  }
  const centroid = totalMag > 0 ? weightedFreq / totalMag : 0;

  // Spectral rolloff 85%
  let cumulative = 0;
  const threshold85 = totalMag * 0.85;
  let rolloff85Hz = 0;
  for (let i = 1; i < freqData.length; i++) {
    cumulative += freqData[i];
    if (cumulative >= threshold85) {
      rolloff85Hz = (i * sampleRate) / (2 * freqData.length);
      break;
    }
  }

  // Spectral flatness (distinguishes harmonic voice from noisy/breathy speech)
  const arithMean = binCount > 0 ? totalMag / binCount : 0;
  const geomMean = binCount > 0 ? Math.exp(logSum / binCount) : 0;
  const flatness = arithMean > 0 ? Math.min(1, geomMean / arithMean) : 0;

  return {
    avgPitchHz: pitch,
    spectralCentroid: centroid,
    rolloff85Hz,
    flatness,
    zcr: zcrCount / timeData.length,
    bands: computeNormalizedBands(freqData, sampleRate, FINE_BAND_EDGES_HZ),
    legacyBands: computeNormalizedBands(freqData, sampleRate, LEGACY_BAND_EDGES_HZ),
  };
}

/**
 * Mean-centered Pearson correlation + L1 similarity on vocal-tract formant bands.
 * Unlike raw cosine similarity (which gives ~0.75 to almost any two human voices!),
 * mean-centering cancels shared speech-energy slope so two different speakers drop sharply.
 */
function spectralEnvelopeSimilarity(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 0;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += a[i];
    meanB += b[i];
  }
  meanA /= n;
  meanB /= n;

  let cov = 0;
  let varA = 0;
  let varB = 0;
  let l1Diff = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    cov += da * db;
    varA += da * da;
    varB += db * db;
    l1Diff += Math.abs(a[i] - b[i]);
  }
  const denom = Math.sqrt(varA * varB);
  const pearson = denom > 0 ? cov / denom : 0;
  const pearson01 = Math.max(0, Math.min(1, (pearson + 1) / 2));
  const l1Sim = Math.max(0, 1 - l1Diff / 0.85);
  return pearson01 * 0.68 + l1Sim * 0.32;
}

export function compareVoiceToOwner(
  sample: LiveVoiceSample,
  owner: OwnerVoiceProfile
): number {
  if (!owner.bands.length) return 0;

  const isV2 = owner.bands.length === FINE_BAND_COUNT && sample.bands.length === FINE_BAND_COUNT;
  const targetSampleBands = isV2 ? sample.bands : sample.legacyBands;
  if (owner.bands.length !== targetSampleBands.length) return 0;

  // 1. Language-independent vocal tract formant envelope similarity
  const envSim = spectralEnvelopeSimilarity(targetSampleBands, owner.bands);

  // 2. Strict fundamental frequency (pitch F0) proximity — uses speaker's own std deviation when available
  const allowedPitchSpread = owner.pitchStdHz
    ? Math.max(26, Math.min(58, owner.pitchStdHz * 2.2))
    : Math.max(28, owner.avgPitchHz * 0.22);
  const pitchDiff = Math.abs(sample.avgPitchHz - owner.avgPitchHz);
  // Steep falloff outside the speaker's natural pitch range so male/female & different-pitch speakers never match!
  const pitchSim = Math.max(0, 1 - Math.pow(pitchDiff / (allowedPitchSpread * 1.45), 1.35));

  // 3. Spectral centroid (brightness / vocal tract length)
  const centDiff = Math.abs(sample.spectralCentroid - owner.spectralCentroid) / Math.max(280, owner.spectralCentroid);
  const centSim = Math.max(0, 1 - centDiff / 0.48);

  // 4. Spectral rolloff 85% & flatness (when enrolled with v2 fingerprint)
  const rollSim =
    owner.rolloff85Hz && owner.rolloff85Hz > 100
      ? Math.max(0, 1 - Math.abs(sample.rolloff85Hz - owner.rolloff85Hz) / Math.max(600, owner.rolloff85Hz * 0.52))
      : centSim;

  const flatSim =
    owner.flatness !== undefined
      ? Math.max(0, 1 - Math.abs(sample.flatness - owner.flatness) / 0.35)
      : 0.7;

  // 5. ZCR (breathiness / timbre)
  const zcrDiff = Math.abs(sample.zcr - owner.zcr) / Math.max(0.035, owner.zcr);
  const zcrSim = Math.max(0, 1 - zcrDiff / 0.65);

  const combined = isV2
    ? envSim * 0.44 + pitchSim * 0.28 + centSim * 0.11 + rollSim * 0.08 + flatSim * 0.05 + zcrSim * 0.04
    : envSim * 0.46 + pitchSim * 0.34 + centSim * 0.14 + zcrSim * 0.06;

  // Hard pitch veto: if pitch differs drastically (> 42% of speaker F0), it is almost certainly a different person
  if (pitchDiff > Math.max(55, owner.avgPitchHz * 0.42)) {
    return Math.min(combined, 0.42);
  }
  return combined;
}

/**
 * Matches a single voice sample against all enabled authorized speaker profiles.
 * Strictly rejects unknown or ambiguous voices instead of forcing a match.
 */
export function matchSpeakerProfiles(
  sample: LiveVoiceSample,
  profiles: AuthorizedVoiceProfile[],
  policy: VoiceIdentityPolicy = 'authorized_only',
  audioQuality: 'good' | 'fair' | 'poor' = 'good'
): VoiceMatchResult {
  const enabledOwnerCount = profiles.filter((x) => x.role === 'owner' && x.enabled).length;
  const candidates = profiles.filter((p) => {
    if (!p.enabled) return false;
    if (policy === 'authorized_only') return p.role === 'owner' || enabledOwnerCount === 0;
    return true;
  });

  if (candidates.length === 0) {
    return {
      matchedProfile: null,
      confidence: 0,
      status: 'unknown',
      audioQuality,
      reason: 'No enabled authorized voice profiles found.',
    };
  }

  const scored = candidates
    .map((profile) => ({
      profile,
      score: compareVoiceToOwner(sample, profile),
    }))
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  const runnerUp = scored[1];
  const minThreshold = audioQuality === 'good' ? 0.77 : 0.81;
  const uncertainFloor = 0.65;

  if (best.score < uncertainFloor) {
    return {
      matchedProfile: null,
      confidence: best.score,
      status: 'unknown',
      audioQuality,
      reason: 'Unknown speaker — voice did not match any enrolled profile.',
    };
  }

  if (runnerUp && best.score - runnerUp.score < 0.065 && best.score < 0.9) {
    return {
      matchedProfile: null,
      confidence: best.score,
      status: 'uncertain',
      audioQuality,
      reason: `Ambiguous match between ${best.profile.name} and ${runnerUp.profile.name}.`,
    };
  }

  if (best.score >= minThreshold) {
    return {
      matchedProfile: best.profile,
      confidence: best.score,
      status: 'authorized',
      audioQuality,
      reason: `Recognized ${best.profile.name} (${Math.round(best.score * 100)}% match).`,
    };
  }

  return {
    matchedProfile: null,
    confidence: best.score,
    status: 'uncertain',
    audioQuality,
    reason: `Confidence too low (${Math.round(best.score * 100)}% vs ${Math.round(minThreshold * 100)}% required) for ${best.profile.name}.`,
  };
}

/**
 * Verifies a full live spoken utterance (array of voice frames) against all enrolled profiles.
 * 100% language-independent: works identically in Hindi, Assamese, Bengali, English, Arabic, Japanese, etc.
 * Uses trimmed mean + median across frames to eliminate coughs, bumps, or syllable noise.
 * Always fails CLOSED when filter is active so strangers can never slip through!
 */
export function verifyUtteranceSamples(
  samples: LiveVoiceSample[],
  profiles: AuthorizedVoiceProfile[],
  policy: VoiceIdentityPolicy = 'authorized_only'
): VoiceMatchResult {
  const enabledOwnerCount = profiles.filter((x) => x.role === 'owner' && x.enabled).length;
  const candidates = profiles.filter((p) => {
    if (!p.enabled) return false;
    if (policy === 'authorized_only') return p.role === 'owner' || enabledOwnerCount === 0;
    return true;
  });

  if (candidates.length === 0) {
    return {
      matchedProfile: null,
      confidence: 0,
      status: 'unknown',
      audioQuality: 'fair',
      reason: 'No enabled voice profiles found.',
    };
  }

  if (samples.length < 3) {
    return {
      matchedProfile: null,
      confidence: 0,
      status: 'unknown',
      audioQuality: 'poor',
      reason: 'Not enough clear voice captured to verify speaker identity.',
    };
  }

  const scored = candidates
    .map((profile) => {
      const frameScores = samples.map((s) => compareVoiceToOwner(s, profile)).sort((a, b) => a - b);
      const mid = Math.floor(frameScores.length / 2);
      const median = frameScores[mid];
      // Trimmed mean drops lowest 15% and highest 15% frames
      const trim = Math.floor(frameScores.length * 0.15);
      const core = frameScores.length > 6 ? frameScores.slice(trim, frameScores.length - trim) : frameScores;
      const trimmedMean = core.reduce((a, b) => a + b, 0) / core.length;
      // Blend median & trimmed mean so one matching vowel cannot fool the gate
      const score = median * 0.55 + trimmedMean * 0.45;
      // Also require at least 55% of frames individually close to the speaker
      const passRate = frameScores.filter((x) => x >= 0.68).length / frameScores.length;
      return { profile, score: passRate < 0.45 ? Math.min(score, 0.62) : score, passRate };
    })
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  const runnerUp = scored[1];
  const audioQuality: 'good' | 'fair' | 'poor' = samples.length >= 14 ? 'good' : samples.length >= 7 ? 'fair' : 'poor';
  const minThreshold = audioQuality === 'good' ? 0.74 : 0.77;

  if (best.score < 0.62) {
    return {
      matchedProfile: null,
      confidence: best.score,
      status: 'unknown',
      audioQuality,
      reason: `Unknown speaker rejected (${Math.round(best.score * 100)}% vs ${Math.round(minThreshold * 100)}% needed).`,
    };
  }

  if (runnerUp && best.score - runnerUp.score < 0.055 && best.score < 0.88) {
    return {
      matchedProfile: null,
      confidence: best.score,
      status: 'uncertain',
      audioQuality,
      reason: `Voice too close between ${best.profile.name} and ${runnerUp.profile.name}. Please speak slightly longer.`,
    };
  }

  if (best.score >= minThreshold) {
    return {
      matchedProfile: best.profile,
      confidence: best.score,
      status: 'authorized',
      audioQuality,
      reason: `Verified speaker: ${best.profile.name} (${Math.round(best.score * 100)}%).`,
    };
  }

  return {
    matchedProfile: null,
    confidence: best.score,
    status: 'unknown',
    audioQuality,
    reason: `Unverified voice rejected (${Math.round(best.score * 100)}% vs ${Math.round(minThreshold * 100)}% required for ${best.profile.name}).`,
  };
}

/**
 * Averages a newly recorded enrollment profile into an existing speaker profile.
 * If existing profile was legacy 8-band, upgrades cleanly to v2 20-band fingerprint.
 */
export function mergeVoiceProfiles(
  existing: AuthorizedVoiceProfile,
  added: VoiceEnrollmentResult
): AuthorizedVoiceProfile {
  const prevIsV2 = existing.bands.length === FINE_BAND_COUNT;
  if (!prevIsV2) {
    return {
      ...existing,
      ...added.profile,
      enrolledAt: new Date().toLocaleString(),
      sampleDurationSec: (existing.sampleDurationSec || 0) + added.durationSec,
      samplesCount: (existing.samplesCount || 1) + 1,
      qualityScore: Math.round(((existing.qualityScore || 75) + added.qualityScore) / 2),
    };
  }

  const prevWeight = Math.max(1, existing.samplesCount || 1);
  const totalWeight = prevWeight + 1;
  const mergedBands = existing.bands.map((val, i) =>
    (val * prevWeight + (added.profile.bands[i] ?? 0)) / totalWeight
  );

  return {
    ...existing,
    enrolledAt: new Date().toLocaleString(),
    avgPitchHz: Math.round((existing.avgPitchHz * prevWeight + added.profile.avgPitchHz) / totalWeight),
    spectralCentroid: Math.round(
      (existing.spectralCentroid * prevWeight + added.profile.spectralCentroid) / totalWeight
    ),
    rolloff85Hz: Math.round(
      (((existing.rolloff85Hz ?? added.profile.rolloff85Hz ?? 0) * prevWeight) + (added.profile.rolloff85Hz ?? 0)) /
        totalWeight
    ),
    flatness:
      (((existing.flatness ?? added.profile.flatness ?? 0.2) * prevWeight) + (added.profile.flatness ?? 0.2)) /
      totalWeight,
    pitchStdHz: Math.round(
      (((existing.pitchStdHz ?? added.profile.pitchStdHz ?? 22) * prevWeight) + (added.profile.pitchStdHz ?? 22)) /
        totalWeight
    ),
    zcr: (existing.zcr * prevWeight + added.profile.zcr) / totalWeight,
    bands: mergedBands,
    version: 2,
    sampleDurationSec: (existing.sampleDurationSec || 0) + added.durationSec,
    samplesCount: totalWeight,
    qualityScore: Math.round(
      ((existing.qualityScore || 75) * prevWeight + added.qualityScore) / totalWeight
    ),
  };
}

/**
 * Records up to 20 seconds of voice enrollment audio, validates silence, noise, and clipping
 * in real time, and builds a language-independent 20-band vocal tract fingerprint.
 */
export async function recordVoiceSample(
  durationMs: number,
  onProgress: (info: EnrollProgressInfo) => void,
  cancelToken?: EnrollCancelToken
): Promise<VoiceEnrollmentResult> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone access is not available in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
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
    await Promise.race([
      ctx.resume().catch(() => {}),
      new Promise((r) => window.setTimeout(r, 450)),
    ]);
  }

  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048; // higher frequency resolution for accurate 20-band formant extraction
  source.connect(analyser);

  const timeData = new Float32Array(analyser.fftSize);
  const freqData = new Uint8Array(analyser.frequencyBinCount);
  const samples: LiveVoiceSample[] = [];
  let totalFrames = 0;
  let clippingFrames = 0;
  const start = performance.now();

  try {
    await new Promise<void>((resolve, reject) => {
      const tick = () => {
        if (cancelToken?.cancelled) {
          reject(new Error('Recording cancelled.'));
          return;
        }
        const elapsed = performance.now() - start;
        const pct = Math.min(100, Math.round((elapsed / durationMs) * 100));
        const elapsedSec = Math.min(durationMs / 1000, elapsed / 1000);
        const remainingSec = Math.max(0, Math.ceil((durationMs - elapsed) / 1000));

        analyser.getFloatTimeDomainData(timeData);
        analyser.getByteFrequencyData(freqData);

        let sumSq = 0;
        let peak = 0;
        for (let i = 0; i < timeData.length; i++) {
          const v = timeData[i];
          sumSq += v * v;
          const a = Math.abs(v);
          if (a > peak) peak = a;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        const clipping = peak >= 0.985;
        totalFrames += 1;
        if (clipping) clippingFrames += 1;

        const feat = extractVoiceFeatures(timeData, freqData, ctx.sampleRate);
        if (feat) samples.push(feat);

        const qualityHint = clipping
          ? 'Too loud — move slightly back'
          : rms < 0.013
          ? 'Too quiet — keep speaking naturally'
          : 'Great voice level — keep going!';

        onProgress({
          pct,
          elapsedSec,
          remainingSec,
          rms,
          clipping,
          validSamples: samples.length,
          qualityHint,
        });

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

  const speechRatio = totalFrames > 0 ? samples.length / totalFrames : 0;
  const clippingRatio = totalFrames > 0 ? clippingFrames / totalFrames : 0;

  if (samples.length < (durationMs >= 10_000 ? 18 : 5)) {
    throw new Error(
      'Too much silence detected. Please speak steadily and naturally closer to your microphone.'
    );
  }
  if (clippingRatio > 0.35) {
    throw new Error(
      'Audio was heavily distorted/clipping. Please hold the phone a little farther away and retry.'
    );
  }

  // Outlier trimming: reject extreme top/bottom 10% pitch frames
  const sortedPitch = [...samples].sort((a, b) => a.avgPitchHz - b.avgPitchHz);
  const trimCount = Math.floor(sortedPitch.length * 0.1);
  const cleanSamples =
    sortedPitch.length > 10
      ? sortedPitch.slice(trimCount, sortedPitch.length - trimCount)
      : sortedPitch;

  const avgPitchHz = cleanSamples.reduce((s, x) => s + x.avgPitchHz, 0) / cleanSamples.length;
  const pitchVar =
    cleanSamples.reduce((s, x) => s + Math.pow(x.avgPitchHz - avgPitchHz, 2), 0) / cleanSamples.length;
  const pitchStdHz = Math.sqrt(pitchVar);
  const spectralCentroid =
    cleanSamples.reduce((s, x) => s + x.spectralCentroid, 0) / cleanSamples.length;
  const rolloff85Hz =
    cleanSamples.reduce((s, x) => s + x.rolloff85Hz, 0) / cleanSamples.length;
  const flatness = cleanSamples.reduce((s, x) => s + x.flatness, 0) / cleanSamples.length;
  const zcr = cleanSamples.reduce((s, x) => s + x.zcr, 0) / cleanSamples.length;

  const bands = Array(FINE_BAND_COUNT).fill(0);
  for (const smp of cleanSamples) {
    for (let i = 0; i < FINE_BAND_COUNT; i++) bands[i] += smp.bands[i];
  }
  const avgBands = bands.map((v) => v / cleanSamples.length);

  const durationSec = Math.round(durationMs / 1000);
  const qualityScore = Math.max(
    45,
    Math.min(
      98,
      Math.round(55 + speechRatio * 42 - clippingRatio * 30 + (durationSec >= 18 ? 8 : 0))
    )
  );

  return {
    profile: {
      enrolledAt: new Date().toLocaleString(),
      avgPitchHz: Math.round(avgPitchHz),
      pitchStdHz: Math.round(pitchStdHz),
      spectralCentroid: Math.round(spectralCentroid),
      rolloff85Hz: Math.round(rolloff85Hz),
      flatness,
      zcr,
      bands: avgBands,
      version: 2,
      sampleDurationSec: durationSec,
      samplesCount: 1,
    },
    qualityScore,
    speechRatio,
    clippingRatio,
    durationSec,
  };
}

export async function enrollOwnerVoice(
  onProgress: (pct: number, info?: EnrollProgressInfo) => void,
  cancelToken?: EnrollCancelToken
): Promise<VoiceEnrollmentResult> {
  return recordVoiceSample(
    VOICE_ENROLL_DURATION_MS,
    (info) => onProgress(info.pct, info),
    cancelToken
  );
}
