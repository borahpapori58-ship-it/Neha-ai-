import type { NehaTone } from '../types';

const VALID_TONES = new Set<NehaTone>([
  'normal',
  'funny',
  'laugh',
  'angry',
  'sad',
  'cry',
  'excited',
  'romantic',
  'whisper',
]);

export function extractNehaTone(fullText: string): {
  cleanText: string;
  tone: NehaTone | null;
} {
  const match = fullText.match(/\[\[NEHA_TONE:\s*([a-zA-Z]+)\s*\]\]/i);
  const cleanText = fullText
    .replace(/\[\[NEHA_TONE:[\s\S]*?\]\]/gi, '')
    .replace(/\[\[NEHA_ACTION:[\s\S]*?\]\]/gi, '')
    .trim();

  if (!match) {
    return { cleanText, tone: null };
  }
  const candidate = match[1].toLowerCase() as NehaTone;
  return {
    cleanText,
    tone: VALID_TONES.has(candidate) ? candidate : null,
  };
}

export function stripNehaControlTags(raw: string): string {
  return raw
    .replace(/\[\[NEHA_ACTION:[\s\S]*?\]\]/gi, '')
    .replace(/\[\[NEHA_TONE:[\s\S]*?\]\]/gi, '')
    .replace(/\[\[NEHA_(ACTION|TONE):[\s\S]*$/gi, '')
    .trim();
}

export function detectEmotionTone(replyText: string, userPrompt = ''): NehaTone {
  const r = replyText.toLowerCase();
  const u = userPrompt.toLowerCase();
  const combined = `${r} ${u}`;

  // Crying / weeping / heartbroken
  if (
    /[😭😢😿]|(\b(cry|crying|weep|weeping|sobbing|tears|ro rahi|rona aa|rona aa raha|aansu|bura laga)\b)|रो रही|रोना आ|आंसू|কান্দি/i.test(
      r
    ) ||
    /\b(make me cry|cry for me|rona|ro do|weep)\b/i.test(u)
  ) {
    return 'cry';
  }

  // Laughing / amused
  if (
    /[😂🤣😆😹]|(\b(ha\s*ha+|he\s*he+|lol|lmao|rofl|hansi|hans rahi|giggle|chuckle|haha+)\b)|हा\s*हा|हँस रही|हंसी|হাঁহি/i.test(
      r
    )
  ) {
    return 'laugh';
  }

  // Angry / annoyed / playful scolding
  if (
    /[😠😡😤🤬]|(\b(angry|gussa|naraz|irritat|annoyed|shut up|naughty|badtameez|daant|warning|serious hoon|mat karo|chup raho)\b)|गुस्सा|नाराज़|नाराज|খং/i.test(
      combined
    )
  ) {
    return 'angry';
  }

  // Sad / sorry / emotional / lonely
  if (
    /[😔😞☹️🙁💔]|(\b(sad|sorry|dukh|dukhi|udaa?s|akela|miss you so much|hurt|afsos|maaf|heartbroken)\b)|दुखी|उदास|अफसोस|মাফ|দুখ/i.test(
      r
    )
  ) {
    return 'sad';
  }

  // Funny / playful / joke
  if (
    /[😜😝🤪😏🤭]|(\b(joke|funny|mazaak|mazak|comedy|pagal|buddhu|chutkula|kidding|prank)\b)|मज़ाक|मजाक|चुटकुला|ধেমালি/i.test(
      combined
    )
  ) {
    return 'funny';
  }

  // Excited / celebratory / cheerful
  if (
    /[🎉🥳✨🤩👏]|(\b(yay|woohoo|awesome|congrat|badhai|shandar|amazing|zabardast|super excited|maza aa gaya)\b)|बधाई|शानदार|ज़बरदस्त/i.test(
      r
    )
  ) {
    return 'excited';
  }

  // Romantic / caring / sweet
  if (
    /[❤️💕💖💗😍😘🥰]|(\b(love|pyar|pyaar|jaan|sweetheart|darling|miss you|hug|cute|lovely|romantic|dil)\b)|प्यार|जान|दिल|মৰম/i.test(
      r
    )
  ) {
    return 'romantic';
  }

  // Whisper / soothing / sleepy / goodnight
  if (
    /[🤫🌙😴💤]|(\b(good\s*night|so jao|sleep well|whisper|dheere se|shhh|quietly|sweet dreams)\b)|शुभ\s*रात्रि|सो\s*जाओ/i.test(
      r
    )
  ) {
    return 'whisper';
  }

  return 'normal';
}

export function getToneFallbackPitchRate(
  tone: NehaTone,
  baseRate: number,
  basePitch: number
): { rate: number; pitch: number } {
  switch (tone) {
    case 'funny':
      return { rate: Math.min(1.25, baseRate * 1.07), pitch: Math.min(1.3, basePitch * 1.09) };
    case 'laugh':
      return { rate: Math.min(1.28, baseRate * 1.12), pitch: Math.min(1.34, basePitch * 1.14) };
    case 'angry':
      return { rate: Math.min(1.22, baseRate * 1.06), pitch: Math.max(0.85, basePitch * 0.92) };
    case 'sad':
      return { rate: Math.max(0.76, baseRate * 0.87), pitch: Math.max(0.86, basePitch * 0.93) };
    case 'cry':
      return { rate: Math.max(0.74, baseRate * 0.83), pitch: Math.min(1.22, basePitch * 1.06) };
    case 'excited':
      return { rate: Math.min(1.28, baseRate * 1.1), pitch: Math.min(1.3, basePitch * 1.11) };
    case 'romantic':
      return { rate: Math.max(0.8, baseRate * 0.93), pitch: Math.min(1.2, basePitch * 1.04) };
    case 'whisper':
      return { rate: Math.max(0.76, baseRate * 0.85), pitch: Math.max(0.88, basePitch * 0.96) };
    default:
      return { rate: baseRate, pitch: basePitch };
  }
}
