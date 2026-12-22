import type {
  ActionLink,
  DeviceHealthSnapshot,
  MemoryItem,
  NehaAction,
  SettingsTab,
  VoiceSettings,
  WeatherSnapshot,
} from '../types';

export interface CommandRouterContext {
  health: DeviceHealthSnapshot;
  memories: MemoryItem[];
  voiceSettings: VoiceSettings;
  touchGuardActive: boolean;
  weather?: WeatherSnapshot | null;
}

export interface LocalCommandResult {
  replyText: string;
  action: NehaAction;
  actionLink?: ActionLink;
}

export function sanitizeActionUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('tel:')) {
    const cleanedPhone = trimmed.slice(4).replace(/[^0-9+*#]/g, '');
    return cleanedPhone.length >= 3 ? `tel:${cleanedPhone}` : null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizePhoneDigits(raw: string): string {
  return raw.replace(/[^0-9+]/g, '');
}

const HINDI_SCRIPT_RE = /[\u0900-\u097F]/;
const ASSAMESE_SCRIPT_RE = /[\u0980-\u09FF]/;
const HINGLISH_HINT_RE =
  /\b(kholo|khol|chalao|chala|baja|bajao|banao|lagao|laga|karo|kar|batao|bata|dikhao|dikha|lo|lelo|band|chalu|jalao|jala|yaad|rakhna|baje|ghante|mera|meri|mere|kitni|kitna|hua|hai|hain|aaj|subah|shaam|raat|tez|dheere|chup|saaf|hatao|bhejo|likho|dhoondo)\b/i;

function pickLang(input: string): 'hi' | 'hinglish' | 'as' | 'en' {
  if (ASSAMESE_SCRIPT_RE.test(input)) return 'as';
  if (HINDI_SCRIPT_RE.test(input)) return 'hi';
  if (HINGLISH_HINT_RE.test(input)) return 'hinglish';
  return 'en';
}

function localized(
  lang: 'hi' | 'hinglish' | 'as' | 'en',
  variants: { en: string; hinglish: string; hi?: string; as?: string }
): string {
  if (lang === 'as') return variants.as || variants.en;
  if (lang === 'hi') return variants.hi || variants.hinglish;
  if (lang === 'hinglish') return variants.hinglish;
  return variants.en;
}

interface SiteShortcut {
  aliases: string[];
  label: string;
  url: string;
  searchUrl?: (q: string) => string;
}

const SITE_SHORTCUTS: SiteShortcut[] = [
  {
    aliases: ['youtube', 'yt', 'यूट्यूब'],
    label: 'YouTube',
    url: 'https://www.youtube.com',
    searchUrl: (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
  },
  {
    aliases: ['whatsapp', 'whats app', 'व्हाट्सएप'],
    label: 'WhatsApp Web',
    url: 'https://web.whatsapp.com',
  },
  {
    aliases: ['instagram', 'insta', 'इंस्टाग्राम'],
    label: 'Instagram',
    url: 'https://www.instagram.com',
  },
  {
    aliases: ['facebook', 'fb', 'फेसबुक'],
    label: 'Facebook',
    url: 'https://www.facebook.com',
  },
  {
    aliases: ['google maps', 'maps', 'map', 'नक्शा', 'मैप'],
    label: 'Google Maps',
    url: 'https://maps.google.com',
    searchUrl: (q) => `https://www.google.com/maps/search/${encodeURIComponent(q)}`,
  },
  {
    aliases: ['gmail', 'mail', 'email', 'जीमेल'],
    label: 'Gmail',
    url: 'https://mail.google.com',
  },
  {
    aliases: ['spotify', 'स्पॉटिफाई'],
    label: 'Spotify',
    url: 'https://open.spotify.com',
    searchUrl: (q) => `https://open.spotify.com/search/${encodeURIComponent(q)}`,
  },
  {
    aliases: ['telegram', 'टेलीग्राम'],
    label: 'Telegram',
    url: 'https://web.telegram.org',
  },
  {
    aliases: ['netflix', 'नेटफ्लिक्स'],
    label: 'Netflix',
    url: 'https://www.netflix.com',
  },
  {
    aliases: ['twitter', 'x.com'],
    label: 'X (Twitter)',
    url: 'https://x.com',
  },
  {
    aliases: ['wikipedia', 'wiki', 'विकिपीडिया'],
    label: 'Wikipedia',
    url: 'https://en.wikipedia.org',
    searchUrl: (q) => `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(q)}`,
  },
  {
    aliases: ['github', 'गिटहब'],
    label: 'GitHub',
    url: 'https://github.com',
  },
  {
    aliases: ['amazon', 'अमेज़न', 'अमेजन'],
    label: 'Amazon',
    url: 'https://www.amazon.in',
    searchUrl: (q) => `https://www.amazon.in/s?k=${encodeURIComponent(q)}`,
  },
  {
    aliases: ['flipkart', 'फ्लिपकार्ट'],
    label: 'Flipkart',
    url: 'https://www.flipkart.com',
    searchUrl: (q) => `https://www.flipkart.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    aliases: ['google drive', 'drive', 'ड्राइव'],
    label: 'Google Drive',
    url: 'https://drive.google.com',
  },
  {
    aliases: ['calendar', 'google calendar', 'कैलेंडर'],
    label: 'Google Calendar',
    url: 'https://calendar.google.com',
  },
  {
    aliases: ['news', 'google news', 'समाचार', 'खबर'],
    label: 'Google News',
    url: 'https://news.google.com',
  },
  {
    aliases: ['calculator', 'calc', 'कैलकुलेटर'],
    label: 'Calculator',
    url: 'https://www.google.com/search?q=calculator',
  },
  {
    aliases: ['translate', 'google translate', 'ट्रांसलेट'],
    label: 'Google Translate',
    url: 'https://translate.google.com',
  },
  {
    aliases: ['google', 'chrome', 'browser', 'गूगल', 'क्रोम'],
    label: 'Google',
    url: 'https://www.google.com',
    searchUrl: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  },
];

const OPEN_VERBS_RE =
  /\b(open|launch|start|go to|visit|kholo|khol|chalu|chalao|chala|baja|bajao|play)\b|खोलो|खोल|चलाओ|बजाओ|খোল|খোলা/i;
const SEARCH_VERBS_RE =
  /\b(search|find|lookup|look up|dhoondo|dhundo|khojo|batana|play|chalao|bajao)\b|सर्च|ढूंढो|खोजो|চাৰ্চ/i;

function parseReminderTiming(input: string): {
  triggerAt: number;
  delaySeconds?: number;
  kind: 'alarm' | 'reminder';
  title: string;
  timeLabel: string;
} | null {
  const lower = input.toLowerCase();
  const isAlarm = /\balarm\b|अलार्म|এলাৰ্ম/i.test(lower);
  const isReminder = /\b(remind|reminder|yaad)\b|याद|रिमाइंडर|মনত পেলা/i.test(lower);
  if (!isAlarm && !isReminder) return null;

  const now = new Date();
  let targetMs: number | null = null;
  let delaySeconds: number | undefined;

  // Relative durations: "in 5 minutes", "5 minute baad", "10 seconds", "2 hours", "2 ghante baad"
  const relMatch = lower.match(
    /(\d+)\s*(sec|secs|second|seconds|सेकंड|min|mins|minute|minutes|मिनट|hr|hrs|hour|hours|ghante|ghanta|घंटे|घंटा)/i
  );
  if (relMatch) {
    const qty = Math.max(1, parseInt(relMatch[1], 10));
    const unit = relMatch[2].toLowerCase();
    if (/sec|सेकंड/.test(unit)) delaySeconds = qty;
    else if (/min|मिनट/.test(unit)) delaySeconds = qty * 60;
    else delaySeconds = qty * 3600;
    targetMs = now.getTime() + Math.min(delaySeconds, 86400 * 7) * 1000;
  }

  // Absolute time: "6:30 pm", "at 7 am", "subah 7 baje", "shaam 6 baje", "6 baje"
  if (targetMs === null) {
    const timeMatch = lower.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|baje|बजे)?/i);
    const hasTimeCue =
      Boolean(timeMatch) &&
      (Boolean(timeMatch?.[3]) ||
        /\bat\b|\bsubah\b|\bshaam\b|\braat\b|\bdopahar\b|\bmorning\b|\bevening\b|\bnight\b|सुबह|शाम|रात|दोपहर/i.test(
          lower
        ));

    if (hasTimeCue && timeMatch) {
      let hour = parseInt(timeMatch[1], 10);
      const minute = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
      const suffix = (timeMatch[3] || '').toLowerCase();

      if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
        if (suffix.startsWith('p') || /shaam|evening|dopahar|raat|night|शाम|रात|दोपहर/i.test(lower)) {
          if (hour < 12 && !/subah|morning|सुबह/i.test(lower)) {
            hour += 12;
          }
        } else if (suffix.startsWith('a') && hour === 12) {
          hour = 0;
        }
        const dt = new Date(now);
        dt.setHours(hour, minute, 0, 0);
        if (dt.getTime() <= now.getTime()) {
          dt.setDate(dt.getDate() + 1);
        }
        targetMs = dt.getTime();
      }
    }
  }

  if (targetMs === null) {
    return null;
  }

  // Clean a concise title out of the command
  const cleanedTitle = input
    .replace(/\b(set|create|add|please|neha|hey|hi|hello|can you|for|me|to|at|in|after|on)\b/gi, ' ')
    .replace(/\b(alarm|remind|reminder|lagao|laga|do|dena|dila|yaad|kar|karo|baad|baje|subah|shaam|raat|dopahar|tomorrow|kal)\b/gi, ' ')
    .replace(/(\d{1,2})(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.|sec|secs|second|seconds|min|mins|minute|minutes|hr|hrs|hour|hours|ghante|ghanta)?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const title = cleanedTitle.length >= 2 ? cleanedTitle.slice(0, 80) : isAlarm ? 'Alarm' : 'Reminder';
  const timeLabel = new Date(targetMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return {
    triggerAt: targetMs,
    delaySeconds,
    kind: isAlarm ? 'alarm' : 'reminder',
    title,
    timeLabel,
  };
}

function stripWakePrefix(raw: string): string {
  return raw
    .replace(/^\s*(hey|hi|hello|ok|okay|oye|suno|sun)?[\s,]*(neha|नेहा|নেহা)[\s,:-]*/i, '')
    .trim();
}

export function matchLocalCommand(
  rawInput: string,
  ctx: CommandRouterContext
): LocalCommandResult | null {
  const input = stripWakePrefix(rawInput).trim();
  const rawLower = rawInput.trim().toLowerCase();
  const lang = pickLang(rawInput);

  // 0. Instant warm replies for simple greetings (saves quota & gives 0ms response)
  if (
    /^(hi|hello|hey|namaste|namaskar|suno|oye|hii+|heyy+)(\s+(neha|jaan|dear|baby|ji|dost))?[\s!.?]*$/i.test(
      rawLower
    )
  ) {
    return {
      action: { type: 'device_report' },
      replyText: localized(lang, {
        en: 'Hey! I am right here with you. How are you doing today?',
        hinglish: 'Hey! Main yahin hoon aapke saath. Boliye, kaise ho aap?',
        hi: 'नमस्ते! मैं यहीं हूँ आपके साथ। बताइए, कैसे हैं आप?',
      }),
    };
  }
  if (
    /^(hi|hello|hey)?[\s,]*(neha)?[\s,]*(how are you|kaise ho|kaisi ho|kya haal hai|how r u|how's it going)[\s!.?]*$/i.test(
      rawLower
    )
  ) {
    return {
      action: { type: 'device_report' },
      replyText: localized(lang, {
        en: 'I am doing wonderful, especially now that you are talking to me! What would you like to do together?',
        hinglish: 'Main bilkul mast hoon, khaaskar aapse baat karke! Boliye, aaj kya karein hum?',
        hi: 'मैं बिल्कुल ठीक हूँ, आपसे बात करके और भी अच्छा लगा! बताइए, आज क्या मदद करूँ?',
      }),
    };
  }
  if (/^(thank you|thanks|shukriya|dhanyawad|thx)(\s+neha)?[\s!.?]*$/i.test(rawLower)) {
    return {
      action: { type: 'device_report' },
      replyText: localized(lang, {
        en: 'You are always welcome! I am happy to help anytime.',
        hinglish: 'Hamesha welcome! Jab bhi zaroorat ho, bas Neha ko bula lena.',
        hi: 'आपका हमेशा स्वागत है! जब भी ज़रूरत हो, मुझे बुला लेना।',
      }),
    };
  }

  if (!input) return null;
  const lower = input.toLowerCase();

  // 1. Touch Guard on/off
  if (/(touch\s*guard|phone\s*guard|screen\s*lock|phone\s*lock|टच\s*गार्ड)/i.test(lower)) {
    const turnOff = /\b(off|disable|stop|band|unlock|hatao|deactivate)\b|बंद|अनलॉक/i.test(lower);
    const turnOn = /\b(on|enable|start|chalu|activate|lagao|lock)\b|चालू|ऑन|लगाओ/i.test(lower);
    if (turnOn || turnOff) {
      const enabled = turnOn && !turnOff;
      return {
        action: { type: 'touch_guard', enabled },
        replyText: enabled
          ? localized(lang, {
              en: 'Touch Guard is ON now. If anyone touches your phone, I will sound the alarm and capture their photo.',
              hinglish: 'Touch Guard ON kar diya hai. Agar kisi ne aapka phone touch kiya to alarm bajega aur main uski photo le lungi.',
              hi: 'टच गार्ड चालू कर दिया है। अगर कोई आपका फोन छुएगा तो अलार्म बजेगा और मैं उसकी फोटो ले लूंगी।',
            })
          : localized(lang, {
              en: 'Touch Guard is turned OFF now.',
              hinglish: 'Touch Guard band kar diya hai.',
              hi: 'टच गार्ड बंद कर दिया है।',
            }),
      };
    }
  }

  // 2. Wake word / Voice Guardian toggle
  if (/(wake\s*word|voice\s*guardian|hands\s*free|always\s*listen|बोलने\s*पर\s*जागना)/i.test(lower)) {
    const turnOff = /\b(off|disable|stop|band|deactivate)\b|बंद/i.test(lower);
    const enabled = !turnOff;
    return {
      action: { type: 'toggle_voice_guardian', enabled },
      replyText: enabled
        ? localized(lang, {
            en: 'Hands-free wake word is ON. Just say "Neha" anytime and I will respond.',
            hinglish: 'Hands-free wake word ON kar diya hai. Bas "Neha" boliyega, main turant sun lungi.',
            hi: 'हैंड्स-फ्री वेक वर्ड चालू कर दिया है। बस "नेहा" बोलिए, मैं तुरंत सुन लूंगी।',
          })
        : localized(lang, {
            en: 'Hands-free wake word is turned OFF.',
            hinglish: 'Wake word band kar diya hai.',
            hi: 'वेक वर्ड बंद कर दिया है।',
          }),
    };
  }

  // 3. Intruder photos gallery
  if (/(intruder|kisne\s*touch|chor\s*photo|captured\s*photo|security\s*photo|किसने\s*छुआ)/i.test(lower)) {
    return {
      action: { type: 'show_intruder_photos' },
      replyText: localized(lang, {
        en: 'Opening Touch Guard intruder photos for you.',
        hinglish: 'Touch Guard ki intruder photos khol rahi hoon.',
        hi: 'टच गार्ड की इंट्रूडर फोटो खोल रही हूँ।',
      }),
    };
  }

  // 4. Flashlight / Torch
  if (/(flash\s*light|flashlight|torch|टॉर्च|फ्लैशलाइट)/i.test(lower)) {
    const turnOff = /\b(off|band|close|disable|stop)\b|बंद/i.test(lower);
    const enabled = !turnOff;
    return {
      action: { type: 'flashlight', enabled },
      replyText: enabled
        ? localized(lang, {
            en: 'Turning on your flashlight now.',
            hinglish: 'Flashlight on karne ki koshish kar rahi hoon.',
            hi: 'फ्लैशलाइट चालू करने की कोशिश कर रही हूँ।',
          })
        : localized(lang, {
            en: 'Turning off the flashlight.',
            hinglish: 'Flashlight band kar rahi hoon.',
            hi: 'फ्लैशलाइट बंद कर रही हूँ।',
          }),
    };
  }

  // 5. Screenshot / Screen capture
  if (/(screen\s*shot|screenshot|screen\s*capture|स्क्रीनशॉट)/i.test(lower)) {
    return {
      action: { type: 'take_screenshot' },
      replyText: localized(lang, {
        en: 'Opening screen capture so you can save a screenshot right away.',
        hinglish: 'Screen capture khol rahi hoon, apni screen select karke screenshot save kar lijiye.',
        hi: 'स्क्रीन कैप्चर खोल रही हूँ, अपनी स्क्रीन चुनकर स्क्रीनशॉट सेव कर लीजिए।',
      }),
    };
  }

  // 6. Camera / Selfie / Click Photo
  if (
    /(open\s+camera|take\s+(a\s+)?(photo|picture|selfie)|click\s+(a\s+)?(photo|selfie)|camera\s*kholo|camera\s*on|selfie\s*lo|photo\s*(lo|khicho|click)|कैमरा|सेल्फी|फोटो\s*लो)/i.test(
      lower
    )
  ) {
    const wantsSelfie = /(selfie|front\s*camera|सेल्फी)/i.test(lower);
    return {
      action: { type: 'open_camera', facing: wantsSelfie ? 'user' : 'environment' },
      replyText: wantsSelfie
        ? localized(lang, {
            en: 'Opening your front camera for a selfie.',
            hinglish: 'Selfie ke liye front camera khol rahi hoon.',
            hi: 'सेल्फी के लिए फ्रंट कैमरा खोल रही हूँ।',
          })
        : localized(lang, {
            en: 'Opening the camera for you right now.',
            hinglish: 'Camera khol rahi hoon, smile karke photo click kar lijiye.',
            hi: 'कैमरा खोल रही हूँ, आराम से फोटो क्लिक कर लीजिए।',
          }),
    };
  }

  // 7. Phone Call link
  const callMatch = input.match(/\b(?:call|dial|phone\s+karo|call\s+karo|कॉल\s*करो)\s+([+0-9][0-9\s-]{2,18})/i);
  if (callMatch) {
    const digits = sanitizePhoneDigits(callMatch[1]);
    const url = sanitizeActionUrl(`tel:${digits}`);
    if (url) {
      return {
        action: { type: 'call_link', phone: digits, label: `Call ${digits}` },
        actionLink: { label: `Call ${digits}`, url, kind: 'tel' },
        replyText: localized(lang, {
          en: `Dialer link is ready for ${digits}. Tap Call below to place the call.`,
          hinglish: `${digits} ke liye call button ready hai, neeche tap karke call laga lijiye.`,
          hi: `${digits} के लिए कॉल बटन तैयार है, नीचे टैप करके कॉल लगा लीजिए।`,
        }),
      };
    }
  }

  // 8. WhatsApp compose link with optional number and message
  const waMatch = input.match(
    /(?:whatsapp|व्हाट्सएप)\s+(?:message\s+|msg\s+|par\s+|pe\s+|to\s+)?([+0-9][0-9\s-]{6,18})(?:\s+(?:saying|message|text|ko|likho|:)\s+(.+))?/i
  );
  if (waMatch) {
    const digits = waMatch[1].replace(/[^0-9]/g, '');
    const msgText = (waMatch[2] || '').trim();
    const waUrl = msgText
      ? `https://wa.me/${digits}?text=${encodeURIComponent(msgText)}`
      : `https://wa.me/${digits}`;
    const safeUrl = sanitizeActionUrl(waUrl);
    if (safeUrl) {
      return {
        action: { type: 'whatsapp_link', phone: digits, text: msgText, label: `WhatsApp ${digits}` },
        actionLink: { label: `Open WhatsApp Chat`, url: safeUrl, kind: 'whatsapp' },
        replyText: localized(lang, {
          en: `I prepared your WhatsApp chat link${msgText ? ' with your message' : ''}. Tap the button below to send it safely.`,
          hinglish: `Maine WhatsApp chat link ready kar diya hai. Neeche button par tap karke safely send kar dijiye.`,
          hi: `मैंने व्हाट्सएप चैट लिंक तैयार कर दिया है। नीचे बटन पर टैप करके सुरक्षित रूप से भेज दीजिए।`,
        }),
      };
    }
  }

  // 9. Clear transcript
  if (/(clear\s+(chat|transcript|conversation|history)|chat\s*(clear|saaf|hatao)|चैट\s*(साफ|क्लियर))/i.test(lower)) {
    return {
      action: { type: 'clear_transcript' },
      replyText: localized(lang, {
        en: 'Conversation cleared. I am ready whenever you want to talk.',
        hinglish: 'Chat clear kar di hai. Jab chahein phir se baat kar lijiye.',
        hi: 'चैट साफ कर दी है। जब चाहें फिर से बात कर लीजिए।',
      }),
    };
  }

  // 10. Mute / Unmute / Speech speed
  if (/\b(mute|chup\s*ho|silent\s*mode|voice\s*off|awaz\s*band)\b|चुप\s*हो/i.test(lower)) {
    return {
      action: { type: 'toggle_mute', muted: true },
      replyText: localized(lang, {
        en: 'Voice replies muted. I will respond quietly in text.',
        hinglish: 'Apni awaaz mute kar li hai. Ab main text me jawab dungi.',
        hi: 'आवाज़ म्यूट कर दी है। अब मैं टेक्स्ट में जवाब दूँगी।',
      }),
    };
  }
  if (/\b(unmute|speak\s*again|voice\s*on|awaz\s*chalu|bolna\s*shuru)\b/i.test(lower)) {
    return {
      action: { type: 'toggle_mute', muted: false },
      replyText: localized(lang, {
        en: 'My voice is back ON. How can I help you?',
        hinglish: 'Meri awaaz phir se ON hai. Boliye, kya madad karun?',
        hi: 'मेरी आवाज़ फिर से चालू है। बोलिए, क्या मदद करूँ?',
      }),
    };
  }
  if (/\b(speak\s*faster|talk\s*faster|tez\s*bolo|fast\s*bolo)\b/i.test(lower)) {
    const nextRate = Math.min(1.25, Number((ctx.voiceSettings.speechRate + 0.12).toFixed(2)));
    return {
      action: { type: 'set_speech_rate', rate: nextRate },
      replyText: localized(lang, {
        en: `Got it, I will speak a little faster now.`,
        hinglish: 'Theek hai, ab main thoda tez bolungi.',
        hi: 'ठीक है, अब मैं थोड़ा तेज़ बोलूँगी।',
      }),
    };
  }
  if (/\b(speak\s*slower|talk\s*slower|dheere\s*bolo|slow\s*bolo)\b/i.test(lower)) {
    const nextRate = Math.max(0.8, Number((ctx.voiceSettings.speechRate - 0.12).toFixed(2)));
    return {
      action: { type: 'set_speech_rate', rate: nextRate },
      replyText: localized(lang, {
        en: `Okay, I will speak gently and slower now.`,
        hinglish: 'Theek hai, ab main thoda dheere aur pyar se bolungi.',
        hi: 'ठीक है, अब मैं थोड़ा धीरे बोलूँगी।',
      }),
    };
  }

  // 11. Save memory
  const rememberMatch = input.match(
    /(?:remember\s+(?:that\s+)?|yaad\s+rakhna\s+(?:ki\s+)?|save\s+memory\s+)(.+)/i
  );
  if (rememberMatch && !/\b(what|kya|dikhao|show|list)\b/i.test(lower)) {
    const memText = rememberMatch[1].trim().slice(0, 220);
    if (memText.length >= 3) {
      return {
        action: { type: 'save_memory', text: memText },
        replyText: localized(lang, {
          en: `Okay, I saved that in my memory: "${memText}".`,
          hinglish: `Theek hai, maine yaad rakh liya: "${memText}".`,
          hi: `ठीक है, मैंने याद रख लिया: "${memText}"।`,
        }),
      };
    }
  }

  // 12. Reminders & Alarms with natural time parsing
  const rem = parseReminderTiming(input);
  if (rem) {
    return {
      action: {
        type: 'add_reminder',
        title: rem.title,
        kind: rem.kind,
        triggerAtIso: new Date(rem.triggerAt).toISOString(),
        delaySeconds: rem.delaySeconds,
      },
      replyText: localized(lang, {
        en: `Your ${rem.kind} "${rem.title}" is set for ${rem.timeLabel}. I will notify you right on time.`,
        hinglish: `Aapka ${rem.kind === 'alarm' ? 'alarm' : 'reminder'} "${rem.title}" ${rem.timeLabel} ke liye set kar diya hai.`,
        hi: `आपका ${rem.kind === 'alarm' ? 'अलार्म' : 'रिमाइंडर'} "${rem.title}" ${rem.timeLabel} के लिए सेट कर दिया है।`,
      }),
    };
  }

  // 13. Open Settings tabs
  const tabMatches: Array<{ re: RegExp; tab: SettingsTab; label: string }> = [
    { re: /\b(android|apk|java\s*source|source\s*code|aab)\b/i, tab: 'android', label: 'Android Java Source' },
    { re: /\b(alarm|reminder)s?\s*(dikhao|show|open|kholo|list)/i, tab: 'alarms', label: 'Alarms & Reminders' },
    { re: /\b(memor(y|ies))\s*(dikhao|show|open|kholo|list)/i, tab: 'memory', label: 'Memory & Privacy' },
    { re: /\b(profile|account)\s*(dikhao|show|open|kholo|edit)/i, tab: 'profile', label: 'Profile & Account' },
    { re: /\b(device|battery|permission)s?\s*(settings|panel|dikhao|open|kholo)/i, tab: 'device', label: 'Device & Permissions' },
    { re: /\b(file|document|pdf|upload|analyze)\s*(open|kholo|dikhao|studio)/i, tab: 'studio', label: 'Files & Analysis' },
    { re: /\b(voice\s*settings|owner\s*voice|voice\s*panel)\b/i, tab: 'voice', label: 'Voice Guardian' },
    { re: /\b(settings|सेटिंग्स)\b/i, tab: 'general', label: 'Settings' },
  ];
  if (/(open|show|kholo|dikhao|go to|खोलो|दिखाओ)/i.test(lower)) {
    for (const tm of tabMatches) {
      if (tm.re.test(lower)) {
        return {
          action: { type: 'open_settings', tab: tm.tab },
          replyText: localized(lang, {
            en: `Opening ${tm.label} for you.`,
            hinglish: `${tm.label} khol rahi hoon.`,
            hi: `${tm.label} खोल रही हूँ।`,
          }),
        };
      }
    }
  }

  // 14. Live Device Health, Weather & Clock queries
  if (
    /\b(weather|mausam|temperature|temp|barish|rain|humidity|forecast)\b|मौसम|बारिश|तापमान|বতৰ/i.test(
      lower
    ) &&
    ctx.weather
  ) {
    const w = ctx.weather;
    return {
      action: { type: 'device_report' },
      replyText: localized(lang, {
        en: `In ${w.city}, it is ${w.temperatureC}°C (${w.condition}), feels like ${w.feelsLikeC}°C. Humidity is ${w.humidity}%, wind ${w.windKmh} km/h, high ${w.tempMaxC}°C and low ${w.tempMinC}°C.`,
        hinglish: `${w.city} me abhi ${w.temperatureC}°C (${w.condition}) hai, feels like ${w.feelsLikeC}°C. Humidity ${w.humidity}% aur hawa ${w.windKmh} km/h hai. Aaj max ${w.tempMaxC}°C aur min ${w.tempMinC}°C rahega.`,
        hi: `${w.city} में अभी ${w.temperatureC}°C (${w.condition}) है, महसूस ${w.feelsLikeC}°C हो रहा है। नमी ${w.humidity}% और हवा ${w.windKmh} km/h है।`,
      }),
    };
  }

  if (
    /\b(battery|charging|storage|ram|memory\s+left|device\s+health|phone\s+status|time\s+kya|what\s+time|current\s+time|today'?s?\s+date|aaj\s+ki\s+date|kitne\s+baje)\b|बैटरी|स्टोरेज|समय|टाइम|तारीख/i.test(
      lower
    ) &&
    !/\b(remember|yaad\s+rakhna)\b/i.test(lower)
  ) {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = now.toLocaleDateString('en-IN', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

    if (/\b(time|kitne\s+baje)\b|समय|टाइम/i.test(lower)) {
      return {
        action: { type: 'device_report' },
        replyText: localized(lang, {
          en: `It is ${timeStr} right now.`,
          hinglish: `Abhi ${timeStr} baj rahe hain.`,
          hi: `अभी ${timeStr} बज रहे हैं।`,
        }),
      };
    }
    if (/\b(date|day|today|aaj)\b|तारीख/i.test(lower)) {
      return {
        action: { type: 'device_report' },
        replyText: localized(lang, {
          en: `Today is ${dateStr}.`,
          hinglish: `Aaj ${dateStr} hai.`,
          hi: `आज ${dateStr} है।`,
        }),
      };
    }
    return {
      action: { type: 'device_report' },
      replyText: localized(lang, {
        en: `Battery is ${ctx.health.batteryLevel} (${ctx.health.charging}), RAM reported is ${ctx.health.memoryGb}, and storage estimate is ${ctx.health.storageInfo}.`,
        hinglish: `Aapke device ki battery ${ctx.health.batteryLevel} (${ctx.health.charging}) hai, RAM ${ctx.health.memoryGb} aur storage ${ctx.health.storageInfo} hai.`,
        hi: `आपके डिवाइस की बैटरी ${ctx.health.batteryLevel} (${ctx.health.charging}) है, RAM ${ctx.health.memoryGb} और स्टोरेज ${ctx.health.storageInfo} है।`,
      }),
    };
  }

  // 15. Open websites / Search YouTube, Google, Maps, Spotify, etc.
  const hasOpenIntent = OPEN_VERBS_RE.test(input);
  const hasSearchIntent = SEARCH_VERBS_RE.test(input);

  if (hasOpenIntent || hasSearchIntent) {
    for (const site of SITE_SHORTCUTS) {
      const matchedAlias = site.aliases.find((alias) =>
        new RegExp(`(^|\\s)${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$|[,.!?])`, 'i').test(
          lower
        )
      );
      if (!matchedAlias) continue;

      // Extract search query if user asked to search/play something on that platform
      let query = '';
      if (site.searchUrl) {
        const afterPrep = input.match(
          new RegExp(
            `(?:on|pe|par|in|me|mein)\\s+${matchedAlias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(?:search|play|find|chalao|bajao|dhoondo|for)?\\s*(.+)`,
            'i'
          )
        );
        const beforePrep = input.match(
          new RegExp(
            `(?:search|play|find|dhoondo|chalao|bajao)\\s+(.+?)\\s+(?:on|pe|par|in|me|mein)\\s+${matchedAlias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
            'i'
          )
        );
        const afterSite = input.match(
          new RegExp(
            `${matchedAlias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(?:pe|par|me|mein|on)?\\s*(?:search|play|find|chalao|bajao|dhoondo|for)?\\s*(.+)`,
            'i'
          )
        );
        const candidate = (beforePrep?.[1] || afterPrep?.[1] || afterSite?.[1] || '')
          .replace(/\b(open|kholo|khol|please|karo|kar|do|chalao|bajao|search|pe|par|mein|me|on|for)\b/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        if (candidate.length >= 2 && candidate.toLowerCase() !== matchedAlias.toLowerCase()) {
          query = candidate;
        }
      }

      const targetUrl = query && site.searchUrl ? site.searchUrl(query) : site.url;
      const safeUrl = sanitizeActionUrl(targetUrl);
      if (safeUrl) {
        const btnLabel = query ? `Open ${site.label}: ${query.slice(0, 28)}` : `Open ${site.label}`;
        return {
          action: { type: 'open_url', url: safeUrl, label: btnLabel },
          actionLink: { label: btnLabel, url: safeUrl, kind: 'web' },
          replyText: query
            ? localized(lang, {
                en: `Ready! I prepared "${query}" on ${site.label}. Tap the button below to launch it.`,
                hinglish: `Ready hai! ${site.label} par "${query}" kholne ke liye neeche button par tap kijiye.`,
                hi: `तैयार है! ${site.label} पर "${query}" खोलने के लिए नीचे बटन पर टैप कीजिए।`,
              })
            : localized(lang, {
                en: `Here is ${site.label}. Tap the button below to open it right away.`,
                hinglish: `${site.label} ready hai, neeche button par tap karke abhi khol lijiye.`,
                hi: `${site.label} तैयार है, नीचे बटन पर टैप करके अभी खोल लीजिए।`,
              }),
        };
      }
    }

    // Generic "search <query>" -> Google Search link
    const googleQueryMatch = input.match(
      /^(?:search(?:\s+for)?|google|dhoondo|find)\s+(.+)/i
    );
    if (googleQueryMatch) {
      const q = googleQueryMatch[1].replace(/\b(on\s+google|google\s+pe|google\s+par|karo)\b/gi, '').trim();
      if (q.length >= 2) {
        const safeUrl = sanitizeActionUrl(`https://www.google.com/search?q=${encodeURIComponent(q)}`);
        if (safeUrl) {
          return {
            action: { type: 'open_url', url: safeUrl, label: `Search Google: ${q.slice(0, 28)}` },
            actionLink: { label: `Search Google`, url: safeUrl, kind: 'web' },
            replyText: localized(lang, {
              en: `I prepared a Google search for "${q}". Tap below to open results.`,
              hinglish: `"${q}" ke liye Google search ready hai. Neeche tap karke dekhiye.`,
              hi: `"${q}" के लिए गूगल सर्च तैयार है। नीचे टैप करके देखिए।`,
            }),
          };
        }
      }
    }
  }

  return null;
}
