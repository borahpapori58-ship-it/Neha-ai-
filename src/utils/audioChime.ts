let alarmIntervalId: number | null = null;
let alarmCtx: AudioContext | null = null;
let alarmOsc: OscillatorNode | null = null;
let alarmGain: GainNode | null = null;

export function playSoftChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99]; // C5 E5 G5 soft triad

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.12 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.7);
    });
  } catch {
    // Audio playback may be blocked prior to user gesture
  }
}

export function startIntruderAlarm(): void {
  if (alarmIntervalId !== null) return; // Already ringing
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.16, ctx.currentTime);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();

    alarmCtx = ctx;
    alarmOsc = osc;
    alarmGain = gain;

    let high = true;
    alarmIntervalId = window.setInterval(() => {
      if (!alarmOsc || !alarmCtx) return;
      high = !high;
      try {
        alarmOsc.frequency.setValueAtTime(high ? 1020 : 680, alarmCtx.currentTime);
      } catch {
        // ignore
      }
    }, 320);
  } catch {
    // Audio blocked if no user gesture yet
  }
}

export function stopIntruderAlarm(): void {
  if (alarmIntervalId !== null) {
    window.clearInterval(alarmIntervalId);
    alarmIntervalId = null;
  }
  if (alarmOsc) {
    try {
      alarmOsc.stop();
      alarmOsc.disconnect();
    } catch {
      // ignore
    }
    alarmOsc = null;
  }
  if (alarmGain) {
    try {
      alarmGain.disconnect();
    } catch {
      // ignore
    }
    alarmGain = null;
  }
  if (alarmCtx) {
    alarmCtx.close().catch(() => {});
    alarmCtx = null;
  }
}

export function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/\[\[NEHA_ACTION:[\s\S]*?\]\]/g, '')
    .replace(/```[\s\S]*?```/g, 'I have written the code in the transcript for you.')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/#+\s+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Detects the dominant language script of NEHA's reply so both Gemini TTS
 * and browser SpeechSynthesis speak naturally in that exact language.
 */
export function detectTextLanguage(text: string, fallback = 'en-IN'): string {
  if (!text) return fallback;
  // Assamese-specific characters (ৰ, ৱ) distinguish Assamese from Bengali
  if (/[\u09F0\u09F1]/.test(text)) return 'as-IN';
  // Bengali script
  if (/[\u0980-\u09FF]/.test(text)) return 'bn-IN';
  // Devanagari (Hindi / Marathi)
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  // Gurmukhi (Punjabi)
  if (/[\u0A00-\u0A7F]/.test(text)) return 'pa-IN';
  // Gujarati
  if (/[\u0A80-\u0AFF]/.test(text)) return 'gu-IN';
  // Tamil
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta-IN';
  // Telugu
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te-IN';
  // Kannada
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn-IN';
  // Malayalam
  if (/[\u0D00-\u0D7F]/.test(text)) return 'ml-IN';
  // Arabic / Urdu
  if (/[\u0600-\u06FF]/.test(text)) return 'ur-PK';
  // Japanese (Hiragana / Katakana)
  if (/[\u3040-\u30FF]/.test(text)) return 'ja-JP';
  // Korean (Hangul)
  if (/[\uAC00-\uD7AF]/.test(text)) return 'ko-KR';
  // Chinese (CJK)
  if (/[\u4E00-\u9FFF]/.test(text)) return 'zh-CN';
  // Cyrillic (Russian)
  if (/[\u0400-\u04FF]/.test(text)) return 'ru-RU';

  // Common Hinglish / Romanized Hindi cues -> still prefer Indian English/Hindi warm pronunciation
  if (/\b(kaise|kaisa|kaisi|tum|main|mera|meri|aap|bahut|pyaar|pyar|dil|jaanu|jaan|shukriya|namaste|accha|theek|thik|raat|subah|kya|hai|hoon|hu|karo|batao)\b/i.test(text)) {
    return 'hi-IN';
  }

  return fallback === 'auto' ? 'en-IN' : fallback;
}

export function pickPreferredFemaleVoice(
  voices: SpeechSynthesisVoice[],
  preferredUri: string,
  langCode: string
): SpeechSynthesisVoice | undefined {
  if (voices.length === 0) return undefined;

  if (preferredUri) {
    const exact = voices.find((v) => v.voiceURI === preferredUri);
    if (exact && (langCode === 'auto' || exact.lang.toLowerCase().startsWith(langCode.toLowerCase().split('-')[0]))) {
      return exact;
    }
  }

  const normalizedLang = langCode === 'auto' ? '' : langCode.toLowerCase().split('-')[0];
  const femaleHints = [
    'neerja',
    'swara',
    'heera',
    'kalpana',
    'tanishaa',
    'aria',
    'samantha',
    'zira',
    'victoria',
    'karen',
    'moira',
    'tessa',
    'susan',
    'female',
    'google हिन्दी',
    'google বাংলা',
    'google uk english female',
    'google us english',
    'ava',
    'emma',
    'serena',
    'veena',
    'sara',
    'linda',
    'allison',
  ];

  const pool = normalizedLang
    ? voices.filter((v) => v.lang.toLowerCase().startsWith(normalizedLang))
    : voices;
  const searchList = pool.length > 0 ? pool : voices;

  for (const hint of femaleHints) {
    const match = searchList.find((v) => v.name.toLowerCase().includes(hint));
    if (match) return match;
  }

  return searchList.find((v) => v.default) || searchList[0];
}
