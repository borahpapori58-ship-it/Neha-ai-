export interface VoskModelSpec {
  id: string;
  lang: string; // e.g. 'hi', 'en-in', 'en-us', 'gu', 'te'
  langText: string; // e.g. 'Hindi', 'Indian English'
  name: string;
  sizeText: string;
  sizeBytes: number;
  type: 'small' | 'big' | 'spk';
  url: string;
  license: string;
  source: 'alphacephei.com/vosk/models';
}

/**
 * Curated offline snapshot of official FREE Alpha Cephei Vosk speech models
 * (refreshed live from https://alphacephei.com/vosk/models/model-list.json when online).
 * Every URL is a genuine free public download — no API key, no account required.
 */
export const VOSK_FALLBACK_CATALOG: VoskModelSpec[] = [
  { id: 'vosk-model-small-en-in-0.4', lang: 'en-in', langText: 'Indian English', name: 'vosk-model-small-en-in-0.4', sizeText: '35.8 MiB', sizeBytes: 37539020, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-hi-0.22', lang: 'hi', langText: 'Hindi', name: 'vosk-model-small-hi-0.22', sizeText: '42.4 MiB', sizeBytes: 44459622, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-hi-0.22.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-en-us-0.15', lang: 'en-us', langText: 'US English', name: 'vosk-model-small-en-us-0.15', sizeText: '39.3 MiB', sizeBytes: 41205931, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-en-gb-0.15', lang: 'en-gb', langText: 'UK English', name: 'vosk-model-small-en-gb-0.15', sizeText: '40.8 MiB', sizeBytes: 42781900, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-gb-0.15.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-gu-0.42', lang: 'gu', langText: 'Gujarati', name: 'vosk-model-small-gu-0.42', sizeText: '103.0 MiB', sizeBytes: 108003328, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-gu-0.42.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-te-0.42', lang: 'te', langText: 'Telugu', name: 'vosk-model-small-te-0.42', sizeText: '57.7 MiB', sizeBytes: 60502835, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-te-0.42.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-ar-0.3', lang: 'ar', langText: 'Arabic', name: 'vosk-model-small-ar-0.3', sizeText: '99.5 MiB', sizeBytes: 104333312, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-ar-0.3.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-ar-tn-0.1-linto', lang: 'ar-tn', langText: 'Arabic Tunisian', name: 'vosk-model-small-ar-tn-0.1-linto', sizeText: '158.0 MiB', sizeBytes: 165675008, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-ar-tn-0.1-linto.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-br-0.8', lang: 'br', langText: 'Breton', name: 'vosk-model-br-0.8', sizeText: '78.0 MiB', sizeBytes: 81788928, type: 'big', url: 'https://alphacephei.com/vosk/models/vosk-model-br-0.8.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-ca-0.4', lang: 'ca', langText: 'Catalan', name: 'vosk-model-small-ca-0.4', sizeText: '41.4 MiB', sizeBytes: 43411046, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-ca-0.4.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-cn-0.22', lang: 'cn', langText: 'Chinese', name: 'vosk-model-small-cn-0.22', sizeText: '41.9 MiB', sizeBytes: 43935334, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-cn-0.22.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-cs-0.4-rhasspy', lang: 'cs', langText: 'Czech', name: 'vosk-model-small-cs-0.4-rhasspy', sizeText: '44.0 MiB', sizeBytes: 46137344, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-cs-0.4-rhasspy.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-nl-0.22', lang: 'nl', langText: 'Dutch', name: 'vosk-model-small-nl-0.22', sizeText: '38.6 MiB', sizeBytes: 40475033, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-nl-0.22.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-eo-0.42', lang: 'eo', langText: 'Esperanto', name: 'vosk-model-small-eo-0.42', sizeText: '41.8 MiB', sizeBytes: 43830476, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-eo-0.42.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-fa-0.42', lang: 'fa', langText: 'Farsi / Persian', name: 'vosk-model-small-fa-0.42', sizeText: '51.0 MiB', sizeBytes: 53477376, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-fa-0.42.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-tl-ph-generic-0.6', lang: 'tl-ph', langText: 'Filipino / Tagalog', name: 'vosk-model-tl-ph-generic-0.6', sizeText: '313.9 MiB', sizeBytes: 329148006, type: 'big', url: 'https://alphacephei.com/vosk/models/vosk-model-tl-ph-generic-0.6.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-fr-0.22', lang: 'fr', langText: 'French', name: 'vosk-model-small-fr-0.22', sizeText: '40.3 MiB', sizeBytes: 42257612, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-fr-0.22.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-ka-0.42', lang: 'ka', langText: 'Georgian', name: 'vosk-model-small-ka-0.42', sizeText: '43.6 MiB', sizeBytes: 45717913, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-ka-0.42.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-de-0.15', lang: 'de', langText: 'German', name: 'vosk-model-small-de-0.15', sizeText: '44.3 MiB', sizeBytes: 46451916, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-de-0.15.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-el-gr-0.7', lang: 'el-gr', langText: 'Greek', name: 'vosk-model-el-gr-0.7', sizeText: '1.0 GiB', sizeBytes: 1073741824, type: 'big', url: 'https://alphacephei.com/vosk/models/vosk-model-el-gr-0.7.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-it-0.22', lang: 'it', langText: 'Italian', name: 'vosk-model-small-it-0.22', sizeText: '47.4 MiB', sizeBytes: 49702502, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-it-0.22.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-ja-0.22', lang: 'ja', langText: 'Japanese', name: 'vosk-model-small-ja-0.22', sizeText: '47.4 MiB', sizeBytes: 49702502, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-ja-0.22.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-kz-0.42', lang: 'kz', langText: 'Kazakh', name: 'vosk-model-small-kz-0.42', sizeText: '56.9 MiB', sizeBytes: 59663974, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-kz-0.42.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-ko-0.22', lang: 'ko', langText: 'Korean', name: 'vosk-model-small-ko-0.22', sizeText: '82.9 MiB', sizeBytes: 86926950, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-ko-0.22.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-ky-0.42', lang: 'ky', langText: 'Kyrgyz', name: 'vosk-model-small-ky-0.42', sizeText: '48.7 MiB', sizeBytes: 51065651, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-ky-0.42.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-pl-0.22', lang: 'pl', langText: 'Polish', name: 'vosk-model-small-pl-0.22', sizeText: '50.5 MiB', sizeBytes: 52953088, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-pl-0.22.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-pt-0.3', lang: 'pt', langText: 'Portuguese', name: 'vosk-model-small-pt-0.3', sizeText: '30.9 MiB', sizeBytes: 32400998, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-pt-0.3.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-ru-0.22', lang: 'ru', langText: 'Russian', name: 'vosk-model-small-ru-0.22', sizeText: '44.1 MiB', sizeBytes: 46242201, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-ru-0.22.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-es-0.42', lang: 'es', langText: 'Spanish', name: 'vosk-model-small-es-0.42', sizeText: '38.0 MiB', sizeBytes: 39845888, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-es-0.42.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-sv-rhasspy-0.15', lang: 'sv', langText: 'Swedish', name: 'vosk-model-small-sv-rhasspy-0.15', sizeText: '289.4 MiB', sizeBytes: 303457894, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-sv-rhasspy-0.15.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-tg-0.22', lang: 'tg', langText: 'Tajik', name: 'vosk-model-small-tg-0.22', sizeText: '49.5 MiB', sizeBytes: 51904512, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-tg-0.22.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-tr-0.3', lang: 'tr', langText: 'Turkish', name: 'vosk-model-small-tr-0.3', sizeText: '35.1 MiB', sizeBytes: 36805017, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-tr-0.3.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-uk-v3-small', lang: 'ua', langText: 'Ukrainian', name: 'vosk-model-small-uk-v3-small', sizeText: '137.2 MiB', sizeBytes: 143864627, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-uk-v3-small.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-uz-0.22', lang: 'uz', langText: 'Uzbek', name: 'vosk-model-small-uz-0.22', sizeText: '48.7 MiB', sizeBytes: 51065651, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-uz-0.22.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-small-vn-0.4', lang: 'vn', langText: 'Vietnamese', name: 'vosk-model-small-vn-0.4', sizeText: '32.1 MiB', sizeBytes: 33659289, type: 'small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-vn-0.4.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
  { id: 'vosk-model-spk-0.4', lang: 'all', langText: 'Speaker ID (All Languages)', name: 'vosk-model-spk-0.4', sizeText: '13.2 MiB', sizeBytes: 13841203, type: 'spk', url: 'https://alphacephei.com/vosk/models/vosk-model-spk-0.4.zip', license: 'Apache-2.0', source: 'alphacephei.com/vosk/models' },
];

/**
 * Auto-detects the spoken/written language code from text/transcript and maps it
 * to the best official Vosk model code (or notes Whisper fallback for languages
 * without an official Alpha Cephei Vosk model yet, like Assamese/Bengali).
 */
export function detectVoskLanguage(text: string): {
  langCode: string;
  label: string;
  hasOfficialVosk: boolean;
  note: string;
} {
  const t = text.trim();
  if (!t) return { langCode: 'en-in', label: 'Indian English', hasOfficialVosk: true, note: 'Default' };
  if (/[\u09F0\u09F1]/.test(t)) return { langCode: 'as-in', label: 'Assamese (অসমীয়া)', hasOfficialVosk: false, note: 'No official Vosk model yet — uses Whisper Base (99 languages) or Online Speech' };
  if (/[\u0980-\u09FF]/.test(t)) return { langCode: 'bn-in', label: 'Bengali (বাংলা)', hasOfficialVosk: false, note: 'No official Vosk model yet — uses Whisper Base (99 languages) or Online Speech' };
  if (/[\u0900-\u097F]/.test(t)) return { langCode: 'hi', label: 'Hindi (हिन्दी)', hasOfficialVosk: true, note: 'Matched vosk-model-small-hi-0.22' };
  if (/[\u0A80-\u0AFF]/.test(t)) return { langCode: 'gu', label: 'Gujarati (ગુજરાતી)', hasOfficialVosk: true, note: 'Matched vosk-model-small-gu-0.42' };
  if (/[\u0C00-\u0C7F]/.test(t)) return { langCode: 'te', label: 'Telugu (తెలుగు)', hasOfficialVosk: true, note: 'Matched vosk-model-small-te-0.42' };
  if (/[\u0600-\u06FF]/.test(t)) {
    if (/[پچژگ]/.test(t)) return { langCode: 'fa', label: 'Farsi / Persian', hasOfficialVosk: true, note: 'Matched vosk-model-small-fa-0.42' };
    return { langCode: 'ar', label: 'Arabic', hasOfficialVosk: true, note: 'Matched vosk-model-small-ar-0.3' };
  }
  if (/[\u0400-\u04FF]/.test(t)) {
    if (/[іїєґ]/i.test(t)) return { langCode: 'ua', label: 'Ukrainian', hasOfficialVosk: true, note: 'Matched vosk-model-small-uk-v3-small' };
    return { langCode: 'ru', label: 'Russian', hasOfficialVosk: true, note: 'Matched vosk-model-small-ru-0.22' };
  }
  if (/[\u3040-\u30FF]/.test(t)) return { langCode: 'ja', label: 'Japanese', hasOfficialVosk: true, note: 'Matched vosk-model-small-ja-0.22' };
  if (/[\uAC00-\uD7AF]/.test(t)) return { langCode: 'ko', label: 'Korean', hasOfficialVosk: true, note: 'Matched vosk-model-small-ko-0.22' };
  if (/[\u4E00-\u9FFF]/.test(t)) return { langCode: 'cn', label: 'Chinese', hasOfficialVosk: true, note: 'Matched vosk-model-small-cn-0.22' };
  if (/[\u0370-\u03FF]/.test(t)) return { langCode: 'el-gr', label: 'Greek', hasOfficialVosk: true, note: 'Matched vosk-model-el-gr-0.7' };
  if (/[\u10A0-\u10FF]/.test(t)) return { langCode: 'ka', label: 'Georgian', hasOfficialVosk: true, note: 'Matched vosk-model-small-ka-0.42' };

  const lower = t.toLowerCase();
  if (/\b(kaise|kya|mera|meri|aap|tum|hoon|hai|namaste|batao|samjhao|thik|bahut|pyaar|karo|nahi|shukriya|baat)\b/.test(lower)) {
    return { langCode: 'hi', label: 'Hindi / Hinglish', hasOfficialVosk: true, note: 'Matched vosk-model-small-hi-0.22' };
  }
  if (/\b(hola|gracias|buenos|como estas|por favor)\b/.test(lower)) return { langCode: 'es', label: 'Spanish', hasOfficialVosk: true, note: 'Matched vosk-model-small-es-0.42' };
  if (/\b(bonjour|merci|comment|salut)\b/.test(lower)) return { langCode: 'fr', label: 'French', hasOfficialVosk: true, note: 'Matched vosk-model-small-fr-0.22' };
  if (/\b(hallo|danke|guten|wie geht)\b/.test(lower)) return { langCode: 'de', label: 'German', hasOfficialVosk: true, note: 'Matched vosk-model-small-de-0.15' };
  if (/\b(ciao|grazie|buongiorno)\b/.test(lower)) return { langCode: 'it', label: 'Italian', hasOfficialVosk: true, note: 'Matched vosk-model-small-it-0.22' };
  if (/\b(olá|ola|obrigado|bom dia)\b/.test(lower)) return { langCode: 'pt', label: 'Portuguese', hasOfficialVosk: true, note: 'Matched vosk-model-small-pt-0.3' };
  if (/\b(merhaba|teşekkür|nasilsin)\b/.test(lower)) return { langCode: 'tr', label: 'Turkish', hasOfficialVosk: true, note: 'Matched vosk-model-small-tr-0.3' };
  return { langCode: 'en-in', label: 'Indian English', hasOfficialVosk: true, note: 'Matched vosk-model-small-en-in-0.4' };
}
