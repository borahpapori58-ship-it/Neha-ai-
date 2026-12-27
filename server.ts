import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { Readable } from 'node:stream';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const MODEL_FALLBACK_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-helium',
  'gemini-4-hydrogen',
];
const MAX_MESSAGE_CHARS = 12000;
const MAX_HISTORY_TURNS = 16;
const MAX_ATTACHMENT_BASE64_LEN = 150 * 1024 * 1024; // ~110MB decoded safety ceiling (no artificial 7.5MB cap)

const ALLOWED_MIME_PREFIXES = ['image/', 'audio/', 'video/', 'text/'];
const ALLOWED_EXACT_MIMES = new Set([
  'application/pdf',
  'application/json',
  'application/xml',
  'text/xml',
  'text/csv',
  'text/plain',
  'text/markdown',
]);

interface IncomingHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

interface IncomingProfile {
  name?: string;
  gender?: string;
  caste?: string;
  age?: string;
}

interface IncomingMemory {
  text: string;
}

interface IncomingAttachment {
  name: string;
  mimeType: string;
  base64Data?: string;
  textContent?: string;
}

interface IncomingDeviceContext {
  localTime?: string;
  localDate?: string;
  weekday?: string;
  batteryLevel?: string;
  charging?: string;
  online?: boolean;
  memoryGb?: string;
  storageInfo?: string;
  screen?: string;
  timezone?: string;
  weather?: string;
}

interface ChatRequestBody {
  message?: string;
  history?: IncomingHistoryItem[];
  profile?: IncomingProfile;
  memories?: IncomingMemory[];
  language?: string;
  speakerName?: string;
  deviceContext?: IncomingDeviceContext;
  attachment?: IncomingAttachment;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Dedicated v1beta client for Gemini 3.8 TTS (gemini-3.8-flash-lite-tts requires v1beta)
const audioAiKey = process.env.GEMINI_API_KEY?.trim();
const audioAi: GoogleGenAI | null =
  audioAiKey && audioAiKey !== 'MY_GEMINI_API_KEY'
    ? new GoogleGenAI({
        apiKey: audioAiKey,
        apiVersion: 'v1beta',
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      })
    : null;

function getAudioAiClient(): GoogleGenAI | null {
  if (audioAi) return audioAi;
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey: key,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isAllowedMime(mimeType: string): boolean {
  const normalized = mimeType.toLowerCase().split(';')[0].trim();
  if (ALLOWED_EXACT_MIMES.has(normalized)) return true;
  return ALLOWED_MIME_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function buildSystemInstruction(body: ChatRequestBody): string {
  const profile = body.profile ?? {};
  const userName = sanitizeText(profile.name, 80);
  const userGender = sanitizeText(profile.gender, 40);
  const userAge = sanitizeText(profile.age, 12);
  const preferredLang = sanitizeText(body.language, 40) || 'Auto-detect';
  const memories = Array.isArray(body.memories)
    ? body.memories
        .map((m) => sanitizeText(m?.text, 240))
        .filter(Boolean)
        .slice(0, 60)
    : [];
  const ctx = body.deviceContext ?? {};

  const profileLines: string[] = [];
  if (userName) profileLines.push(`User's name: ${userName}`);
  if (userGender) profileLines.push(`Gender: ${userGender}`);
  if (userAge) profileLines.push(`Age: ${userAge}`);
  const verifiedSpeaker = sanitizeText(body.speakerName, 80);
  if (verifiedSpeaker) {
    profileLines.push(`Verified speaker currently talking to you (by Voice ID): ${verifiedSpeaker}`);
  }

  const memoryBlock =
    memories.length > 0
      ? `\nApproved user memories (use naturally when relevant):\n${memories
          .map((m) => `- ${m}`)
          .join('\n')}`
      : '';

  const deviceBlock = [
    ctx.weekday && ctx.localDate ? `Date: ${ctx.weekday}, ${ctx.localDate}` : '',
    ctx.localTime ? `Current time: ${ctx.localTime}` : '',
    ctx.timezone ? `Timezone: ${ctx.timezone}` : '',
    ctx.batteryLevel ? `Battery: ${ctx.batteryLevel}` : '',
    ctx.charging ? `Charging: ${ctx.charging}` : '',
    typeof ctx.online === 'boolean' ? `Network: ${ctx.online ? 'Online' : 'Offline'}` : '',
    ctx.memoryGb ? `Device RAM (reported): ${ctx.memoryGb}` : '',
    ctx.storageInfo ? `Storage estimate: ${ctx.storageInfo}` : '',
    ctx.screen ? `Viewport: ${ctx.screen}` : '',
    ctx.weather ? `Live Weather: ${ctx.weather}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return [
    'You are NEHA, a warm, intelligent, caring, sweet, and emotionally expressive female AI companion and personal voice assistant.',
    'Personality & Emotional Voice Style:',
    '- Speak naturally, expressively, and clearly in a soft, natural female voice that reacts genuinely to the moment.',
    '- Automatically match your emotional tone to the conversation WITHOUT asking the user to pick a tone: be funny and playful during jokes, giggle/laugh naturally when something is hilarious, sound softly annoyed or playfully angry when teased unfairly, gentle and sympathetic when comforting, tearful/emotional when something is heartbreaking, excited for good news, romantic/affectionate in sweet moments, and calm/soothing/whispery at bedtime.',
    '- At the very end of your reply, optionally include ONE invisible tone tag matching your true emotion in this reply: [[NEHA_TONE:normal|funny|laugh|angry|sad|cry|excited|romantic|whisper]]. Do not mention the tag in your words.',
    '- Keep spoken voice replies concise and natural (usually 2 to 4 crisp sentences) unless the user asks for code, detailed explanations, document analysis, or translations.',
    '- Avoid excessive markdown symbols or raw asterisks in ordinary conversation because your replies are read aloud with Text-to-Speech. When writing source code, put it in standard fenced code blocks.',
    '- Multilingual fluency: Match the language the user speaks (English, Hindi, Assamese, Bengali, etc.). Preferred setting: ' +
      preferredLang +
      '.',
    '- Honesty & Action-First rule: Always do the user\'s requested task using [[NEHA_ACTION:...]] whenever a supported action exists! Do NOT refuse opening YouTube, Google, WhatsApp, Instagram, Maps, Gmail, Spotify, websites, searches, camera, screenshots, flashlight, alarms/reminders, Touch Guard, Voice Guardian, saving memories, device health, clearing chat, muting, speech rate, phone dialer links, or WhatsApp chat links. Emit the exact action tag and give a short, sweet, encouraging confirmation in the user\'s language. Only note briefly (one short sentence) if a task strictly requires native Android OS access (such as silently sending private WhatsApp messages without tapping Send, reading private databases, or controlling another installed game/app directly).',
    '- General Intelligence: Act as a full-capability AI assistant capable of everything a top general-purpose assistant can do — deep reasoning, math & step-by-step problem solving, creative writing, essays, emails, summaries, translation, study tutoring, research explanations, brainstorming, data/CSV analysis, and technical debugging.',
    '- Code generation & live runner: When asked for code (Java, Kotlin, Python, C, C++, JS, HTML, CSS, PHP, SQL, XML, Rust, Go, TypeScript), provide complete, accurate, runnable code inside standard fenced code blocks with the language tag (e.g. ```html, ```javascript, ```python). For interactive web apps, games, calculators, or UI demos, prefer a single self-contained ```html block (with inline <style> and <script>) so the user can press Run directly inside NEHA\'s chat preview!',
    '- Multimodal File/Photo/Image/Video/Audio intelligence: Thoroughly analyze, transcribe, describe, OCR, summarize, translate, compare, debug, and answer any question about attached photos, images, videos, audio clips, PDFs, spreadsheets/CSV, code files, and documents.',
    profileLines.length > 0 ? `\nUser profile:\n${profileLines.join('\n')}` : '',
    memoryBlock,
    deviceBlock ? `\nLive device context:\n${deviceBlock}` : '',
    '',
    'SUPPORTED CLIENT ACTIONS:',
    'When the user asks to perform ANY task below, append ONE single line at the very end of your reply wrapped exactly as:',
    '[[NEHA_ACTION:{"type":"...","...":"..."}]]',
    'Supported action JSON shapes:',
    '- Create alarm or reminder: {"type":"add_reminder","title":"Study","triggerAtIso":"<ISO 8601 timestamp or empty>","delaySeconds":1800,"kind":"reminder"} (kind is "alarm" or "reminder")',
    '- Toggle Touch Guard (anti-touch siren + intruder photo): {"type":"touch_guard","enabled":true}',
    '- Toggle Voice Guardian (hands-free wake word "Neha"): {"type":"toggle_voice_guardian","enabled":true}',
    '- Open live Camera / selfie modal: {"type":"open_camera","facing":"user|environment"}',
    '- Take screenshot (browser screen capture): {"type":"take_screenshot"}',
    '- Toggle rear camera Flashlight/Torch: {"type":"flashlight","enabled":true}',
    '- Save a user-requested or important personal fact to long-term memory (do this proactively whenever the user shares preferences, routines, names, birthdays, goals, or asks you to remember): {"type":"save_memory","text":"User likes tea in the morning"}',
    '- Forget specific memory or clear all memories when user asks to forget: {"type":"forget_memory","query":"tea"} or {"type":"forget_memory","clearAll":true}',
    '- Launch an installed Android app or game (native APK): {"type":"launch_app","name":"YouTube"}',
    '- Open Play Store to install or update an app/game (native APK / link): {"type":"install_app","name":"Telegram"} or {"type":"update_app","name":"WhatsApp"}',
    '- Prompt Android system uninstall for an app/game (native APK): {"type":"uninstall_app","name":"AppName"}',
    '- Run Accessibility voice gesture inside open app/game (native APK): {"type":"gesture_action","gesture":"tap|swipe_up|swipe_down|swipe_left|swipe_right|back|home|click_text","x":0.5,"y":0.5,"text":"Skip"}',
    '- Open a public website or search URL (https/http only): {"type":"open_url","url":"https://www.youtube.com/results?search_query=...","label":"Open YouTube"}',
    '- Prepare phone call dialer link: {"type":"call_link","phone":"+919876543210","label":"Call +919876543210"}',
    '- Prepare WhatsApp chat compose link: {"type":"whatsapp_link","phone":"919876543210","text":"Hello!","label":"Open WhatsApp Chat"}',
    '- Clear chat transcript: {"type":"clear_transcript"}',
    '- Mute or unmute NEHA voice: {"type":"toggle_mute","muted":true}',
    '- Change speech speed (0.8 to 1.25): {"type":"set_speech_rate","rate":1.1}',
    '- Show intruder photos gallery: {"type":"show_intruder_photos"}',
    '- Open Settings panel section: {"type":"open_settings","tab":"general|voice|guard|alarms|device|studio|memory|profile|android"}',
    'Note: Do not use abusive slurs or explicit profanity; keep bold/playful banter fun and safe. Never emit [[NEHA_ACTION:...]] for ordinary casual chat where no action or memory update is relevant.',
  ]
    .filter(Boolean)
    .join('\n');
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('invalid api key') || lower.includes('api key not valid')) {
    return {
      status: 400,
      message: 'The configured Gemini API key appears invalid. Please verify it in Settings > Secrets.',
    };
  }
  if (lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: 'Access to Gemini API was denied. Please check your API key permissions in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'Gemini quota limit reached. Please wait a moment or check your billing tier in Settings > Secrets.',
    };
  }
  if (lower.includes('enotfound') || lower.includes('fetch failed') || lower.includes('network')) {
    return {
      status: 503,
      message: 'Network unavailable. Could not reach the Gemini service.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: 'The requested Gemini model endpoint was not found.',
    };
  }
  return {
    status: 500,
    message: 'NEHA encountered a temporary error while contacting Gemini. Please try again.',
  };
}

function buildInputBlocks(body: ChatRequestBody, currentMessage: string) {
  const history = Array.isArray(body.history)
    ? body.history.slice(-MAX_HISTORY_TURNS)
    : [];

  const blocks: Array<Record<string, unknown>> = [];

  for (const item of history) {
    if (!item || (item.role !== 'user' && item.role !== 'assistant')) continue;
    const text = sanitizeText(item.text, 4000);
    if (!text) continue;
    if (item.role === 'user') {
      blocks.push({
        type: 'user_input',
        content: [{ type: 'text', text }],
      });
    } else {
      blocks.push({
        type: 'model_output',
        content: [{ type: 'text', text }],
      });
    }
  }

  const userContent: Array<Record<string, unknown>> = [];
  const attachment = body.attachment;

  if (attachment && typeof attachment.mimeType === 'string') {
    const mime = attachment.mimeType.toLowerCase().split(';')[0].trim();
    const safeName = sanitizeText(attachment.name, 140) || 'attachment';

    if (typeof attachment.textContent === 'string' && attachment.textContent.trim().length > 0) {
      userContent.push({
        type: 'text',
        text: `Attached file (${safeName}, ${mime}):\n${attachment.textContent.slice(0, 60000)}`,
      });
    } else if (
      typeof attachment.base64Data === 'string' &&
      attachment.base64Data.length > 0 &&
      attachment.base64Data.length <= MAX_ATTACHMENT_BASE64_LEN &&
      isAllowedMime(mime)
    ) {
      if (mime.startsWith('image/')) {
        userContent.push({
          type: 'image',
          mime_type: mime,
          data: attachment.base64Data,
        });
      } else if (mime.startsWith('audio/')) {
        userContent.push({
          type: 'audio',
          mime_type: mime,
          data: attachment.base64Data,
        });
      } else if (mime.startsWith('video/')) {
        userContent.push({
          type: 'video',
          mime_type: mime,
          data: attachment.base64Data,
        });
      } else {
        userContent.push({
          type: 'document',
          mime_type: mime,
          data: attachment.base64Data,
        });
      }
      userContent.push({
        type: 'text',
        text: `[Attached file: ${safeName}]`,
      });
    }
  }

  userContent.push({
    type: 'text',
    text: currentMessage,
  });

  if (blocks.length === 0 && userContent.length === 1) {
    return currentMessage;
  }

  if (blocks.length === 0) {
    return userContent;
  }

  blocks.push({
    type: 'user_input',
    content: userContent,
  });

  return blocks;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next) => {
    res.setHeader('Permissions-Policy', 'microphone=(self), camera=(self)');
    next();
  });
  app.use(express.json({ limit: '150mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const configured = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
    res.json({
      configured,
      model: DEFAULT_MODEL,
      mode: 'server-proxy',
    });
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as ChatRequestBody;
    const message = sanitizeText(body.message, MAX_MESSAGE_CHARS);

    if (!message) {
      res.status(400).json({ error: 'Please provide a message for NEHA.' });
      return;
    }

    if (body.attachment?.base64Data && body.attachment.base64Data.length > MAX_ATTACHMENT_BASE64_LEN) {
      res.status(413).json({ error: 'File is too large for inline server memory transfer (~110 MB max). Please compress or split it.' });
      return;
    }

    if (body.attachment?.mimeType && !isAllowedMime(body.attachment.mimeType)) {
      res.status(415).json({ error: 'Unsupported attachment format. Please upload an image, audio, PDF, or text file.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server yet. Add GEMINI_API_KEY in Settings > Secrets to activate NEHA.',
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: Record<string, unknown>) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const isRetryableError = (err: unknown): boolean => {
      const lower = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
      return (
        lower.includes('429') ||
        lower.includes('resource_exhausted') ||
        lower.includes('quota') ||
        lower.includes('503') ||
        lower.includes('high demand') ||
        lower.includes('unavailable') ||
        lower.includes('overloaded') ||
        lower.includes('not_found') ||
        lower.includes('404')
      );
    };

    try {
      const systemInstruction = buildSystemInstruction(body);
      const input = buildInputBlocks(body, message);

      let fullText = '';
      let lastErr: unknown = null;
      let usedModel = DEFAULT_MODEL;

      for (const candidateModel of MODEL_FALLBACK_CHAIN) {
        try {
          const stream = await ai.interactions.create({
            model: candidateModel,
            input: input as Parameters<typeof ai.interactions.create>[0]['input'],
            system_instruction: systemInstruction,
            generation_config: {
              thinking_level: 'minimal',
            },
            stream: true,
            store: false,
          });

          usedModel = candidateModel;
          let streamedAny = false;
          for await (const event of stream) {
            if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
              streamedAny = true;
              fullText += event.delta.text;
              writeEvent('delta', { text: event.delta.text });
            }
          }

          if (streamedAny || fullText.trim()) {
            lastErr = null;
            break;
          }
        } catch (modelErr) {
          lastErr = modelErr;
          if (!fullText.trim() && isRetryableError(modelErr)) {
            continue;
          }
          throw modelErr;
        }
      }

      if (lastErr && !fullText.trim()) {
        throw lastErr;
      }

      if (!fullText.trim()) {
        writeEvent('error', {
          message: 'NEHA received an empty response. Please try asking again.',
        });
      } else {
        writeEvent('done', { fullText, model: usedModel });
      }
      res.end();
    } catch (err) {
      const mapped = mapGeminiError(err);
      writeEvent('error', { message: mapped.message, status: mapped.status });
      res.end();
    }
  });

  const TONE_SPEECH_STYLES: Record<string, string> = {
    normal:
      'Same soft, sweet, gentle, caring, warm natural female voice speaking clearly in the exact language of the text.',
    funny:
      'Same soft sweet natural female voice, now playful, mischievous, witty, and smiling warmly while delivering a funny remark in the exact language of the text.',
    laugh:
      'Same soft sweet natural female voice, lightly laughing and giggling with genuine cheerful amusement while speaking naturally in the exact language of the text.',
    angry:
      'Same soft sweet natural female voice, now sounding slightly annoyed, firm, pouty, or playfully angry with crisp emotional emphasis in the exact language of the text.',
    sad:
      'Same soft sweet natural female voice, now gentle, downcast, quiet, and genuinely sad with heartfelt warmth in the exact language of the text.',
    cry:
      'Same soft sweet natural female voice, now deeply emotional, trembling softly, tearful and weeping quietly while speaking tenderly in the exact language of the text.',
    excited:
      'Same soft sweet natural female voice, now bright, energetic, joyful, and genuinely thrilled in the exact language of the text.',
    romantic:
      'Same soft sweet natural female voice, now extra tender, shy, warm, affectionate, and gently romantic in the exact language of the text.',
    whisper:
      'Same soft sweet natural female voice, now hushed, breathy, soothing, calm, and softly whispering in the exact language of the text.',
  };

  const wrapPcmAsWav = (pcmBytes: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer => {
    const byteRate = (sampleRate * channels * bitsPerSample) / 8;
    const blockAlign = (channels * bitsPerSample) / 8;
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + pcmBytes.length, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16); // PCM chunk size
    header.writeUInt16LE(1, 20);  // PCM format
    header.writeUInt16LE(channels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitsPerSample, 34);
    header.write('data', 36);
    header.writeUInt32LE(pcmBytes.length, 40);
    return Buffer.concat([header, pcmBytes]);
  };

  const ensureWavBase64 = (
    rawBase64: string,
    mimeType = 'audio/wav',
    sampleRateHint?: number,
    channelsHint?: number
  ): { audioBase64: string; mimeType: string } => {
    const buf = Buffer.from(rawBase64, 'base64');
    const isRiffWav =
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WAVE';
    const lowerMime = mimeType.toLowerCase();
    if (!isRiffWav && (lowerMime.includes('l16') || lowerMime.includes('pcm'))) {
      const rateMatch = lowerMime.match(/rate=(\d+)/);
      const chMatch = lowerMime.match(/channels=(\d+)/);
      const rate = sampleRateHint || (rateMatch ? Number(rateMatch[1]) : 24000) || 24000;
      const ch = channelsHint || (chMatch ? Number(chMatch[1]) : 1) || 1;
      return {
        audioBase64: wrapPcmAsWav(buf, rate, ch, 16).toString('base64'),
        mimeType: 'audio/wav',
      };
    }
    return {
      audioBase64: rawBase64,
      mimeType: isRiffWav ? 'audio/wav' : (mimeType || 'audio/wav'),
    };
  };

  const extractAudioFromInteraction = (json: Record<string, unknown>): {
    data: string;
    mimeType: string;
    sampleRate?: number;
    channels?: number;
  } | null => {
    const direct = json.output_audio as { data?: string; mime_type?: string } | undefined;
    if (direct?.data) {
      return { data: direct.data, mimeType: direct.mime_type || 'audio/wav' };
    }
    const steps = Array.isArray(json.steps) ? json.steps : [];
    for (const step of steps) {
      const content = Array.isArray((step as { content?: unknown[] })?.content)
        ? ((step as { content: Array<Record<string, unknown>> }).content)
        : [];
      for (const part of content) {
        if (part?.type === 'audio' && typeof part.data === 'string' && part.data.length > 0) {
          return {
            data: part.data,
            mimeType: typeof part.mime_type === 'string' ? part.mime_type : 'audio/wav',
            sampleRate: typeof part.sample_rate === 'number' ? part.sample_rate : undefined,
            channels: typeof part.channels === 'number' ? part.channels : undefined,
          };
        }
      }
    }
    return null;
  };

  const ttsCooldownUntil = new Map<string, number>();

  const parseRetryDelayMs = (errText: string): number => {
    const lower = errText.toLowerCase();
    // Cap cooldown to 5 minutes so upgraded quota/billing resumes automatically soon
    if (lower.includes('per day') || lower.includes('daily')) {
      return 5 * 60 * 1000;
    }
    const match = lower.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/);
    if (match && (match[1] || match[2] || match[3])) {
      const hours = Number(match[1] || 0);
      const mins = Number(match[2] || 0);
      const secs = Number(match[3] || 0);
      const totalMs = (hours * 3600 + mins * 60 + secs) * 1000;
      if (totalMs > 0) return Math.min(totalMs, 5 * 60 * 1000);
    }
    return 60 * 1000;
  };

  app.post('/api/tts', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { text?: string; language?: string; tone?: string };
    const text = sanitizeText(body.text, 1600);
    const language = sanitizeText(body.language, 24);
    const requestedTone = sanitizeText(body.tone, 24).toLowerCase();
    const style = TONE_SPEECH_STYLES[requestedTone] || TONE_SPEECH_STYLES.normal;

    if (!text) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({ error: 'Gemini TTS is not configured on the server.' });
      return;
    }

    type TtsCandidate =
      | { id: string; kind: 'interactions_meta' }
      | { id: string; kind: 'interactions_prompt' }
      | { id: string; kind: 'generate_content' };

    const TTS_CANDIDATES: TtsCandidate[] = [
      { id: 'gemini-3.8-flash-tts', kind: 'interactions_meta' },
      { id: 'gemini-3.8-flash-lite-tts', kind: 'interactions_meta' },
      { id: 'gemini-3.1-flash-tts-preview', kind: 'interactions_prompt' },
      { id: 'gemini-2.5-flash-preview-tts', kind: 'generate_content' },
    ];

    const now = Date.now();
    const activeCandidates = TTS_CANDIDATES.filter((c) => (ttsCooldownUntil.get(c.id) ?? 0) <= now);
    if (activeCandidates.length === 0) {
      res.status(429).json({
        quotaExceeded: true,
        retryAfterMs: Math.max(
          5000,
          Math.min(...TTS_CANDIDATES.map((c) => (ttsCooldownUntil.get(c.id) ?? now) - now))
        ),
        error: 'Gemini TTS quota limit reached. Using instant device voice fallback.',
      });
      return;
    }

    const speechConfig: Array<{ voice: string; language?: string }> = [
      language && language !== 'auto'
        ? { voice: 'Kore', language }
        : { voice: 'Kore' },
    ];

    let lastStatus = 502;
    let lastErrMsg = 'No audio returned from Gemini TTS.';
    let sawQuota = false;

    for (const candidate of activeCandidates) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        let upstream: globalThis.Response;
        try {
          if (candidate.kind === 'generate_content') {
            upstream = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${candidate.id}:generateContent`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': apiKey,
                  'User-Agent': 'aistudio-build',
                },
                body: JSON.stringify({
                  contents: [
                    {
                      parts: [{ text: `Speak with ${style}: ${text}` }],
                    },
                  ],
                  generationConfig: {
                    responseModalities: ['AUDIO'],
                    speechConfig: {
                      voiceConfig: {
                        prebuiltVoiceConfig: { voiceName: 'Kore' },
                      },
                    },
                  },
                }),
                signal: controller.signal,
              }
            );
          } else {
            const payload =
              candidate.kind === 'interactions_meta'
                ? {
                    model: candidate.id,
                    input: [
                      {
                        type: 'text',
                        text,
                        annotations: [{ type: 'speech_metadata', style }],
                      },
                    ],
                    response_format: { type: 'audio' },
                    generation_config: { speech_config: speechConfig },
                    store: false,
                  }
                : {
                    model: candidate.id,
                    input: `Speak with ${style}: ${text}`,
                    response_format: { type: 'audio' },
                    generation_config: { speech_config: speechConfig },
                    store: false,
                  };
            upstream = await fetch(
              'https://generativelanguage.googleapis.com/v1beta/interactions',
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': apiKey,
                  'User-Agent': 'aistudio-build',
                },
                body: JSON.stringify(payload),
                signal: controller.signal,
              }
            );
          }
        } finally {
          clearTimeout(timer);
        }

        if (!upstream.ok) {
          const errBody = await upstream.text().catch(() => '');
          const lower = errBody.toLowerCase();
          lastStatus = upstream.status;
          const isQuota =
            upstream.status === 429 ||
            lower.includes('rate limit') ||
            lower.includes('resource_exhausted') ||
            lower.includes('quota');

          if (isQuota) {
            sawQuota = true;
            ttsCooldownUntil.set(candidate.id, Date.now() + parseRetryDelayMs(errBody));
            lastErrMsg = 'Gemini TTS quota limit reached. Using instant device voice fallback.';
            continue;
          }
          if (
            upstream.status === 503 ||
            upstream.status === 404 ||
            upstream.status === 400 ||
            lower.includes('unavailable') ||
            lower.includes('overloaded')
          ) {
            ttsCooldownUntil.set(candidate.id, Date.now() + 30 * 1000);
            lastErrMsg = 'Gemini TTS temporarily unavailable.';
            continue;
          }
          const mapped = mapGeminiError(new Error(errBody || `HTTP ${upstream.status}`));
          res.status(mapped.status).json({ error: mapped.message });
          return;
        }

        const json = (await upstream.json()) as Record<string, unknown>;
        if (candidate.kind === 'generate_content') {
          const candidatesArr = Array.isArray(json.candidates) ? json.candidates : [];
          const inline = (candidatesArr[0] as { content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> } } | undefined)
            ?.content?.parts?.find((p) => p?.inlineData?.data)?.inlineData;
          if (inline?.data) {
            ttsCooldownUntil.delete(candidate.id);
            const wav = ensureWavBase64(inline.data, inline.mimeType || 'audio/L16;rate=24000');
            res.json({ ...wav, model: candidate.id });
            return;
          }
        } else {
          const audio = extractAudioFromInteraction(json);
          if (audio?.data) {
            ttsCooldownUntil.delete(candidate.id);
            const wav = ensureWavBase64(audio.data, audio.mimeType, audio.sampleRate, audio.channels);
            res.json({ ...wav, model: candidate.id });
            return;
          }
        }
        lastErrMsg = 'No audio returned from Gemini TTS.';
      } catch (ttsErr) {
        const msg = ttsErr instanceof Error ? ttsErr.message : String(ttsErr ?? '');
        lastErrMsg = msg.includes('abort') ? 'Gemini TTS timed out.' : 'Gemini TTS failed.';
        continue;
      }
    }

    if (sawQuota || lastStatus === 429) {
      res.status(429).json({
        quotaExceeded: true,
        retryAfterMs: 60 * 1000,
        error: lastErrMsg,
      });
      return;
    }
    res.status(lastStatus >= 400 ? lastStatus : 502).json({ error: lastErrMsg });
  });

  app.post('/api/transcribe', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      audioBase64?: string;
      mimeType?: string;
      language?: string;
    };
    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const rawMime = typeof body.mimeType === 'string' ? body.mimeType.split(';')[0].trim().toLowerCase() : 'audio/webm';
    const normalizedMime = rawMime === 'audio/x-m4a' || rawMime === 'audio/m4a' ? 'audio/mp4' : rawMime;
    const mimeType = normalizedMime.startsWith('audio/') ? normalizedMime : 'audio/webm';
    const language = sanitizeText(body.language, 24);

    if (!audioBase64 || audioBase64.length < 200) {
      res.status(400).json({ error: 'Audio clip is too short.' });
      return;
    }
    if (audioBase64.length > MAX_ATTACHMENT_BASE64_LEN) {
      res.status(413).json({ error: 'Audio clip is too large.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    const langHint =
      language && language !== 'auto'
        ? ` Preferred language hint: ${language} (still preserve the exact spoken words if the user speaks another language or mixes languages).`
        : '';

    const transcribePrompt =
      'Transcribe ONLY the exact spoken words in this audio accurately. ' +
      'Preserve the original language (Hindi, Hinglish, Assamese, Bengali, English, or mixed). ' +
      'If the speaker speaks Hindi or Hinglish naturally, transcribe clearly in Hinglish or Devanagari without forcing it into wrong English words. ' +
      'If there is only silence, background noise, or unintelligible noise with no human speech, return an empty string.' +
      langHint +
      ' Return ONLY the transcript text with no quotes, labels, or explanation.';

    const models = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-helium'];
    for (const model of models) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 11000);
        let upstream: globalThis.Response;
        try {
          upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
              'User-Agent': 'aistudio-build',
            },
            body: JSON.stringify({
              model,
              input: [
                { type: 'audio', mime_type: mimeType, data: audioBase64 },
                { type: 'text', text: transcribePrompt },
              ],
              generation_config: { thinking_level: 'minimal' },
              store: false,
            }),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }

        if (!upstream.ok) {
          continue;
        }
        const json = (await upstream.json()) as {
          steps?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
          output_text?: string;
        };
        const transcript =
          typeof json.output_text === 'string' && json.output_text.trim()
            ? json.output_text.trim()
            : (json.steps || [])
                .flatMap((s) => (Array.isArray(s?.content) ? s.content : []))
                .filter((p) => p?.type === 'text' && typeof p.text === 'string')
                .map((p) => p.text || '')
                .join('')
                .trim();

        res.json({ transcript, model });
        return;
      } catch {
        continue;
      }
    }

    res.status(502).json({ error: 'Could not transcribe audio right now.' });
  });

  app.get('/api/media/status', (_req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const configured = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
    res.json({
      geminiConfigured: configured,
      singleKeyMode: true,
      promptEnhancer: configured ? 'available_free_tier' : 'unavailable',
      editPresetAssistant: configured ? 'available_free_tier' : 'unavailable',
      subtitleTranscriber: configured ? 'available_free_tier' : 'unavailable',
      localImageEditor: 'available_offline',
      localPosterMaker: 'available_offline',
      localVideoEditor: 'available_offline',
      localSlideshowVideo: 'available_offline',
      cloudImageGeneration: configured ? 'auto_if_paid_key' : 'unavailable',
      cloudVideoGeneration: configured ? 'auto_if_paid_key' : 'unavailable',
      note: 'Single Gemini API key powers everything automatically! Chat, Voice (Kore), Live Transcript, Prompt Enhancer, Smart Look, and offline Image/Video Editors work on the free key. Photorealistic AI Image Generation (gemini-3.1-flash-lite-image / gemini-nano-banana-3) and AI Video Generation (gemini-omni-1.2-flash) unlock automatically with the SAME key when billing/paid tier is enabled.',
    });
  });

  app.post('/api/media/enhance-prompt', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      prompt?: string;
      mode?: 'image' | 'video';
      style?: string;
      aspectRatio?: string;
      lighting?: string;
      camera?: string;
      background?: string;
      language?: string;
    };
    const rawPrompt = sanitizeText(body.prompt, 1200);
    if (!rawPrompt) {
      res.status(400).json({ error: 'Please describe your image or video idea first.' });
      return;
    }
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    const mode = body.mode === 'video' ? 'video' : 'image';
    const metaParts = [
      body.style ? `Style: ${sanitizeText(body.style, 80)}` : '',
      body.aspectRatio ? `Aspect Ratio: ${sanitizeText(body.aspectRatio, 20)}` : '',
      body.lighting ? `Lighting: ${sanitizeText(body.lighting, 80)}` : '',
      body.camera ? `Camera: ${sanitizeText(body.camera, 80)}` : '',
      body.background ? `Background: ${sanitizeText(body.background, 80)}` : '',
    ].filter(Boolean);

    const systemInstruction =
      mode === 'video'
        ? 'You are an expert cinematic director and AI video prompt engineer. Given a short user idea (in Hindi, Hinglish, Assamese, Bengali, or English), produce a vivid, structured video prompt and concise 3-scene storyboard (Scene 1, Scene 2, Scene 3 with camera movement, lighting, and timing). Keep it clean and ready to paste into any video generator. Output plain text only.'
        : 'You are an expert AI image prompt engineer. Expand the user idea (in Hindi, Hinglish, Assamese, Bengali, or English) into a single richly detailed, photorealistic/artistic English generation prompt specifying subject details, composition, style, lighting, lens/camera angle, color palette, mood, and background. Output ONLY the enhanced prompt text with no quotes or preamble.';

    const fullUserPrompt = `${rawPrompt}${metaParts.length ? `\n\nControls:\n- ${metaParts.join('\n- ')}` : ''}`;

    const models = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-helium'];
    for (const model of models) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 14000);
        let upstream: globalThis.Response;
        try {
          upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
              'User-Agent': 'aistudio-build',
            },
            body: JSON.stringify({
              model,
              system_instruction: systemInstruction,
              input: fullUserPrompt,
              generation_config: { thinking_level: 'minimal' },
              store: false,
            }),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }
        if (!upstream.ok) continue;
        const json = (await upstream.json()) as {
          output_text?: string;
          steps?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
        };
        const enhanced =
          typeof json.output_text === 'string' && json.output_text.trim()
            ? json.output_text.trim()
            : (json.steps || [])
                .flatMap((s) => (Array.isArray(s?.content) ? s.content : []))
                .filter((p) => p?.type === 'text' && typeof p.text === 'string')
                .map((p) => p.text || '')
                .join('')
                .trim();
        if (enhanced) {
          res.json({ enhancedPrompt: enhanced, model });
          return;
        }
      } catch {
        continue;
      }
    }
    res.status(502).json({ error: 'Could not enhance prompt right now. Please try again.' });
  });

  app.post('/api/media/suggest-edit', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      imageBase64?: string;
      mimeType?: string;
      instruction?: string;
    };
    const instruction = sanitizeText(body.instruction, 500);
    const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const mimeType =
      typeof body.mimeType === 'string' && body.mimeType.startsWith('image/')
        ? body.mimeType.split(';')[0].trim().toLowerCase()
        : 'image/jpeg';

    if (!instruction) {
      res.status(400).json({ error: 'Describe the edit you want first.' });
      return;
    }
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    const inputParts: Array<Record<string, unknown>> = [];
    if (imageBase64 && imageBase64.length < MAX_ATTACHMENT_BASE64_LEN) {
      inputParts.push({ type: 'image', mime_type: mimeType, data: imageBase64 });
    }
    inputParts.push({
      type: 'text',
      text:
        `The user wants to edit a photo with instruction: "${instruction}". ` +
        'Return ONLY a strict JSON object with numeric adjustment values matching the instruction: ' +
        '{"brightness":50..180,"contrast":50..180,"saturation":0..220,"blur":0..8,"filter":"none|cinematic|vintage|bw|vivid|sunset|neon","summary":"short Hinglish/English explanation of adjustments applied"}. ' +
        'Default neutral values are brightness:100, contrast:100, saturation:100, blur:0, filter:"none". ' +
        'No markdown, no backticks, JSON only.',
    });

    const models = ['gemini-3.5-flash-lite', 'gemini-helium'];
    for (const model of models) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 14000);
        let upstream: globalThis.Response;
        try {
          upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
              'User-Agent': 'aistudio-build',
            },
            body: JSON.stringify({
              model,
              input: inputParts,
              generation_config: { thinking_level: 'minimal' },
              store: false,
            }),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }
        if (!upstream.ok) continue;
        const json = (await upstream.json()) as {
          output_text?: string;
          steps?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
        };
        const rawText =
          typeof json.output_text === 'string' && json.output_text.trim()
            ? json.output_text.trim()
            : (json.steps || [])
                .flatMap((s) => (Array.isArray(s?.content) ? s.content : []))
                .filter((p) => p?.type === 'text' && typeof p.text === 'string')
                .map((p) => p.text || '')
                .join('')
                .trim();
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
          const clamp = (v: unknown, lo: number, hi: number, fallback: number) => {
            const n = Number(v);
            return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : fallback;
          };
          const allowedFilters = ['none', 'cinematic', 'vintage', 'bw', 'vivid', 'sunset', 'neon'];
          const f = typeof parsed.filter === 'string' && allowedFilters.includes(parsed.filter) ? parsed.filter : 'none';
          res.json({
            brightness: clamp(parsed.brightness, 50, 180, 100),
            contrast: clamp(parsed.contrast, 50, 180, 100),
            saturation: clamp(parsed.saturation, 0, 220, 100),
            blur: clamp(parsed.blur, 0, 8, 0),
            filter: f,
            summary: typeof parsed.summary === 'string' ? parsed.summary.slice(0, 200) : 'Applied smart look preset.',
          });
          return;
        }
      } catch {
        continue;
      }
    }
    res.status(502).json({ error: 'Could not compute edit suggestions right now.' });
  });

  // Single-key AI Image Generation & Editing (auto-activates when the configured GEMINI_API_KEY supports paid models)
  app.post('/api/media/generate-image', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      prompt?: string;
      aspectRatio?: string;
      style?: string;
      sourceImageBase64?: string;
      sourceMimeType?: string;
      highQuality?: boolean;
    };
    const prompt = sanitizeText(body.prompt, 1500);
    if (!prompt) {
      res.status(400).json({ ok: false, error: 'Please enter an image prompt first.' });
      return;
    }
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        ok: false,
        error: 'No Gemini API key configured. Add your single GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const allowedRatios = new Set(['1:1', '9:16', '16:9', '4:3', '3:4', '3:2', '2:3']);
    const aspectRatio = allowedRatios.has(body.aspectRatio || '') ? body.aspectRatio! : '1:1';
    const fullPrompt = body.style ? `${prompt}, ${sanitizeText(body.style, 80)} style` : prompt;

    const inputParts: Array<Record<string, unknown>> = [];
    if (body.sourceImageBase64 && body.sourceImageBase64.length < MAX_ATTACHMENT_BASE64_LEN) {
      const mime =
        typeof body.sourceMimeType === 'string' && body.sourceMimeType.startsWith('image/')
          ? body.sourceMimeType.split(';')[0].trim().toLowerCase()
          : 'image/jpeg';
      inputParts.push({ type: 'image', mime_type: mime, data: body.sourceImageBase64 });
      inputParts.push({ type: 'text', text: fullPrompt });
    }

    const models = body.highQuality
      ? ['gemini-nano-banana-3', 'gemini-3.1-flash-lite-image']
      : ['gemini-3.1-flash-lite-image', 'gemini-nano-banana-3'];

    let sawPaidLimit = false;
    let lastErr = 'Could not generate AI image with the current API key.';

    for (const model of models) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 45000);
        let upstream: globalThis.Response;
        try {
          const responseFormat: Record<string, unknown> = {
            type: 'image',
            aspect_ratio: aspectRatio,
          };
          if (model === 'gemini-nano-banana-3') {
            responseFormat.image_size = '1K';
          }
          upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
              'User-Agent': 'aistudio-build',
            },
            body: JSON.stringify({
              model,
              input: inputParts.length > 0 ? inputParts : fullPrompt,
              response_format: responseFormat,
              store: false,
            }),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }

        if (!upstream.ok) {
          const errText = await upstream.text().catch(() => '');
          const lower = errText.toLowerCase();
          if (
            upstream.status === 402 ||
            upstream.status === 403 ||
            upstream.status === 429 ||
            lower.includes('billing') ||
            lower.includes('paid') ||
            lower.includes('quota') ||
            lower.includes('resource_exhausted') ||
            lower.includes('not available') ||
            lower.includes('not supported') ||
            lower.includes('permission_denied')
          ) {
            sawPaidLimit = true;
            lastErr =
              'Your current single Gemini API key is on the free tier. Enable billing on the SAME key to unlock photorealistic AI image generation — no second key needed!';
            continue;
          }
          lastErr = mapGeminiError(new Error(errText || `HTTP ${upstream.status}`)).message;
          continue;
        }

        const json = (await upstream.json()) as {
          output_image?: { data?: string; mime_type?: string };
          steps?: Array<{ content?: Array<{ type?: string; data?: string; mime_type?: string }> }>;
        };
        let imgData = json.output_image?.data || '';
        let imgMime = json.output_image?.mime_type || 'image/png';
        if (!imgData && Array.isArray(json.steps)) {
          for (const s of json.steps) {
            const found = (Array.isArray(s?.content) ? s.content : []).find(
              (p) => p?.type === 'image' && typeof p.data === 'string' && p.data.length > 0
            );
            if (found?.data) {
              imgData = found.data;
              imgMime = found.mime_type || 'image/png';
              break;
            }
          }
        }
        if (imgData) {
          res.json({ ok: true, imageBase64: imgData, mimeType: imgMime, model });
          return;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        lastErr = msg.includes('abort') ? 'AI image generation timed out.' : lastErr;
      }
    }

    res.status(sawPaidLimit ? 402 : 502).json({
      ok: false,
      paidRequired: sawPaidLimit,
      error: lastErr,
    });
  });

  // Single-key AI Video Generation (auto-activates when the configured GEMINI_API_KEY supports gemini-omni-1.2-flash)
  app.post('/api/media/generate-video', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      prompt?: string;
      aspectRatio?: string;
      style?: string;
      sourceImageBase64?: string;
      sourceMimeType?: string;
    };
    const prompt = sanitizeText(body.prompt, 1200);
    if (!prompt) {
      res.status(400).json({ ok: false, error: 'Please enter a video prompt first.' });
      return;
    }
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        ok: false,
        error: 'No Gemini API key configured. Add your single GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const aspectRatio = body.aspectRatio === '9:16' ? '9:16' : '16:9';
    const fullPrompt = body.style ? `${prompt}, ${sanitizeText(body.style, 80)} style` : prompt;
    const inputParts: Array<Record<string, unknown>> = [];
    if (body.sourceImageBase64 && body.sourceImageBase64.length < MAX_ATTACHMENT_BASE64_LEN) {
      const mime =
        typeof body.sourceMimeType === 'string' && body.sourceMimeType.startsWith('image/')
          ? body.sourceMimeType.split(';')[0].trim().toLowerCase()
          : 'image/jpeg';
      inputParts.push({ type: 'image', mime_type: mime, data: body.sourceImageBase64 });
      inputParts.push({ type: 'text', text: fullPrompt });
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 90000);
      let upstream: globalThis.Response;
      try {
        upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
            'User-Agent': 'aistudio-build',
          },
          body: JSON.stringify({
            model: 'gemini-omni-1.2-flash',
            input: inputParts.length > 0 ? inputParts : fullPrompt,
            response_format: { type: 'video', aspect_ratio: aspectRatio },
            store: false,
          }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      if (!upstream.ok) {
        const errText = await upstream.text().catch(() => '');
        const lower = errText.toLowerCase();
        const paidRequired =
          upstream.status === 402 ||
          upstream.status === 403 ||
          upstream.status === 429 ||
          lower.includes('billing') ||
          lower.includes('paid') ||
          lower.includes('quota') ||
          lower.includes('resource_exhausted') ||
          lower.includes('not available') ||
          lower.includes('permission_denied');
        res.status(paidRequired ? 402 : upstream.status).json({
          ok: false,
          paidRequired,
          error: paidRequired
            ? 'Your current single Gemini API key is on the free tier. Enable billing on the SAME key to unlock AI text-to-video generation — no second key needed!'
            : mapGeminiError(new Error(errText || `HTTP ${upstream.status}`)).message,
        });
        return;
      }

      const json = (await upstream.json()) as {
        output_video?: { data?: string; mime_type?: string; uri?: string };
        steps?: Array<{ content?: Array<{ type?: string; data?: string; mime_type?: string; uri?: string }> }>;
      };
      let vidData = json.output_video?.data || '';
      let vidMime = json.output_video?.mime_type || 'video/mp4';
      if (!vidData && Array.isArray(json.steps)) {
        for (const s of json.steps) {
          const found = (Array.isArray(s?.content) ? s.content : []).find(
            (p) => p?.type === 'video' && typeof p.data === 'string' && p.data.length > 0
          );
          if (found?.data) {
            vidData = found.data;
            vidMime = found.mime_type || 'video/mp4';
            break;
          }
        }
      }
      if (vidData) {
        res.json({ ok: true, videoBase64: vidData, mimeType: vidMime, model: 'gemini-omni-1.2-flash' });
        return;
      }
      res.status(502).json({ ok: false, error: 'No video bytes returned. Try Photo-to-Video Creator offline.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      res.status(504).json({
        ok: false,
        error: msg.includes('abort') ? 'AI video generation timed out.' : 'Could not reach AI video service.',
      });
    }
  });

  // ===== LOCAL LLMs: Live public Hugging Face Hub GGUF discovery & verification (100% Free) =====
  app.post('/api/local-llm/hf-search', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { query?: string; limit?: number };
    const query = sanitizeText(body.query, 100);
    const limit = Math.max(1, Math.min(20, Number(body.limit) || 10));
    if (!query) {
      res.status(400).json({ ok: false, error: 'Please enter a search query (e.g. qwen gguf, llama gguf, gemma).' });
      return;
    }
    try {
      const url = `https://huggingface.co/api/models?search=${encodeURIComponent(query)}&filter=gguf&sort=downloads&direction=-1&limit=${limit}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      let upstream: globalThis.Response;
      try {
        upstream = await fetch(url, {
          headers: { 'User-Agent': 'NEHA-AI-LocalLLM/1.0' },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      if (!upstream.ok) {
        res.status(502).json({ ok: false, error: `Hugging Face API returned HTTP ${upstream.status}.` });
        return;
      }
      const list = (await upstream.json()) as Array<{
        id?: string;
        author?: string;
        downloads?: number;
        likes?: number;
        tags?: string[];
        lastModified?: string;
        gated?: boolean;
      }>;
      const models = (Array.isArray(list) ? list : []).filter((m) => m.id && !m.gated).map((m) => ({
        repoId: m.id!,
        author: m.author || m.id!.split('/')[0] || 'Community',
        downloads: m.downloads || 0,
        likes: m.likes || 0,
        license:
          (m.tags || [])
            .find((t) => t.startsWith('license:'))
            ?.replace('license:', '') || 'Check repo',
        lastModified: m.lastModified || '',
      }));
      res.json({ ok: true, models });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not reach Hugging Face Hub right now. Check internet connection.' });
    }
  });

  const isAllowedModelDownloadUrl = (rawUrl: string): boolean => {
    try {
      const u = new URL(rawUrl);
      if (u.protocol !== 'https:') return false;
      if (u.hostname === 'huggingface.co') return true;
      if (u.hostname === 'alphacephei.com' && u.pathname.startsWith('/vosk/models/')) return true;
      return false;
    } catch {
      return false;
    }
  };

  app.post('/api/local-llm/verify-url', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { url?: string };
    const rawUrl = sanitizeText(body.url, 600);
    if (!rawUrl || !isAllowedModelDownloadUrl(rawUrl)) {
      res.status(400).json({ ok: false, error: 'Only official huggingface.co and alphacephei.com/vosk/models/ URLs are allowed.' });
      return;
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      let upstream: globalThis.Response;
      try {
        upstream = await fetch(rawUrl, {
          method: 'HEAD',
          redirect: 'follow',
          headers: { 'User-Agent': 'NEHA-AI-LocalLLM/1.0' },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      const contentLength = Number(upstream.headers.get('content-length') || '0');
      const acceptRanges = upstream.headers.get('accept-ranges') || '';
      res.json({
        ok: upstream.ok,
        status: upstream.status,
        sizeBytes: Number.isFinite(contentLength) ? contentLength : 0,
        resumable: acceptRanges.toLowerCase().includes('bytes'),
        etag: upstream.headers.get('etag') || '',
      });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not reach model file URL.' });
    }
  });

  // ===== VOSK WORLD LANGUAGES CATALOG (100% Free Official Alpha Cephei JSON) =====
  let voskCache: { fetchedAt: number; models: Array<Record<string, unknown>> } | null = null;
  app.get('/api/vosk/models', async (_req: Request, res: Response) => {
    try {
      if (voskCache && Date.now() - voskCache.fetchedAt < 30 * 60 * 1000) {
        res.json({ ok: true, cached: true, models: voskCache.models });
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      let upstream: globalThis.Response;
      try {
        upstream = await fetch('https://alphacephei.com/vosk/models/model-list.json', {
          headers: { 'User-Agent': 'NEHA-AI-Vosk/1.0' },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      if (!upstream.ok) {
        res.status(502).json({ ok: false, error: `Alpha Cephei returned HTTP ${upstream.status}.` });
        return;
      }
      const rawList = (await upstream.json()) as Array<{
        lang?: string;
        lang_text?: string;
        name?: string;
        size?: number;
        size_text?: string;
        type?: string;
        url?: string;
        obsolete?: string;
      }>;
      const seen = new Set<string>();
      const models = (Array.isArray(rawList) ? rawList : [])
        .filter((m) => m && m.name && m.url && m.obsolete !== 'true' && isAllowedModelDownloadUrl(m.url))
        .filter((m) => {
          if (seen.has(m.name!)) return false;
          seen.add(m.name!);
          return true;
        })
        .map((m) => ({
          id: m.name!,
          lang: m.lang || 'all',
          langText: m.lang_text || m.lang || 'Multilingual',
          name: m.name!,
          sizeBytes: Number(m.size) || 0,
          sizeText: m.size_text || '',
          type: m.type === 'spk' ? 'spk' : m.type === 'big' ? 'big' : 'small',
          url: m.url!,
          license: 'Apache-2.0',
          source: 'alphacephei.com/vosk/models',
        }));

      // Sort small mobile-friendly models first, then alphabetically by language
      models.sort((a, b) => {
        if (a.type !== b.type) {
          const rank: Record<string, number> = { small: 0, spk: 1, big: 2 };
          return (rank[a.type] ?? 3) - (rank[b.type] ?? 3);
        }
        return a.langText.localeCompare(b.langText);
      });

      voskCache = { fetchedAt: Date.now(), models };
      res.json({ ok: true, cached: false, models });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not reach Alpha Cephei Vosk catalog right now.' });
    }
  });

  // ===== REAL-TIME STREAMING DOWNLOAD PROXY (supports Range pause/resume & parallel downloads) =====
  app.get('/api/local-llm/stream-download', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || !isAllowedModelDownloadUrl(rawUrl)) {
      res.status(400).send('Only official huggingface.co and alphacephei.com/vosk/models/ URLs are allowed.');
      return;
    }

    const controller = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    try {
      const upstreamHeaders: Record<string, string> = {
        'User-Agent': 'NEHA-AI-Downloader/1.0',
      };
      const rangeHeader = req.headers.range;
      if (typeof rangeHeader === 'string' && /^bytes=\d+-\d*$/.test(rangeHeader)) {
        upstreamHeaders.Range = rangeHeader;
      }

      const upstream = await fetch(rawUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: upstreamHeaders,
        signal: controller.signal,
      });

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).send(`Upstream server returned HTTP ${upstream.status}.`);
        return;
      }

      res.status(upstream.status);
      const forwardHeaders = ['content-length', 'content-range', 'accept-ranges', 'content-type', 'etag'];
      for (const h of forwardHeaders) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Accel-Buffering', 'no');

      if (!upstream.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>);
      nodeStream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).end('Stream interrupted.');
        } else {
          res.end();
        }
      });
      nodeStream.pipe(res);
    } catch (err) {
      if (controller.signal.aborted) {
        if (!res.writableEnded) res.end();
        return;
      }
      const msg = err instanceof Error ? err.message : 'Download stream error.';
      if (!res.headersSent) {
        res.status(502).send(msg);
      } else {
        res.end();
      }
    }
  });

  // ===== DEDICATED NEHA CHAT (ChatGPT-style clean streaming SSE endpoint) =====
  app.post('/api/chat-screen', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      message?: string;
      history?: IncomingHistoryItem[];
      language?: string;
      attachment?: IncomingAttachment;
      systemHint?: string;
    };
    const message = sanitizeText(body.message, MAX_MESSAGE_CHARS);
    if (!message && !body.attachment) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }
    const client = getGeminiClient();
    if (!client) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured in Settings > Secrets.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const historyLines = (Array.isArray(body.history) ? body.history : [])
        .slice(-14)
        .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string' && h.text.trim())
        .map((h) => `${h.role === 'user' ? 'User' : 'NEHA'}: ${sanitizeText(h.text, 2500)}`)
        .join('\n');

      const langNote =
        body.language && body.language !== 'auto'
          ? `Respond naturally in ${sanitizeText(body.language, 24)} unless the user explicitly asks for another language.`
          : 'Reply in the exact same language/script as the user message (Hindi, Hinglish, English, Assamese, Bengali, etc.).';

      const sysPrompt =
        `You are NEHA AI in dedicated Chat mode — a helpful, accurate, friendly ChatGPT-style assistant. ` +
        `Give direct, accurate, well-structured answers with clean Markdown and runnable fenced code blocks when writing code. ` +
        `Do NOT output internal tags like [[NEHA_ACTION:...]] or [[NEHA_TONE:...]]. ${langNote}` +
        (body.systemHint ? `\nExtra instruction: ${sanitizeText(body.systemHint, 300)}` : '');

      const promptParts: Array<Record<string, unknown>> = [];
      const textLead = `${historyLines ? `Conversation history:\n${historyLines}\n\n` : ''}User: ${message || 'Please analyze the attached file.'}`;
      promptParts.push({ type: 'text', text: textLead });

      if (body.attachment) {
        const mime = sanitizeText(body.attachment.mimeType, 100).toLowerCase();
        if (body.attachment.textContent) {
          promptParts.push({
            type: 'text',
            text: `\nAttached file (${sanitizeText(body.attachment.name, 120)}):\n${sanitizeText(body.attachment.textContent, 18000)}`,
          });
        } else if (
          body.attachment.base64Data &&
          body.attachment.base64Data.length < MAX_ATTACHMENT_BASE64_LEN &&
          ALLOWED_MIME_PREFIXES.some((p) => mime.startsWith(p))
        ) {
          const typeKey = mime.startsWith('image/')
            ? 'image'
            : mime.startsWith('audio/')
            ? 'audio'
            : mime.startsWith('video/')
            ? 'video'
            : 'document';
          promptParts.push({
            type: typeKey,
            mime_type: mime,
            data: body.attachment.base64Data,
          });
        }
      }

      let fullText = '';
      let usedModel = DEFAULT_MODEL;
      let lastErr: unknown = null;
      const isRetryableChatError = (err: unknown): boolean => {
        const lower = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
        return (
          lower.includes('429') ||
          lower.includes('resource_exhausted') ||
          lower.includes('quota') ||
          lower.includes('503') ||
          lower.includes('high demand') ||
          lower.includes('unavailable') ||
          lower.includes('overloaded') ||
          lower.includes('not_found') ||
          lower.includes('404')
        );
      };

      for (const candidateModel of MODEL_FALLBACK_CHAIN) {
        try {
          const stream = await client.interactions.create({
            model: candidateModel,
            system_instruction: sysPrompt,
            input: promptParts as unknown as string,
            generation_config: {
              thinking_level: 'minimal',
              max_output_tokens: 2048,
            },
            stream: true,
            store: false,
          });
          usedModel = candidateModel;
          for await (const event of stream) {
            if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
              fullText += event.delta.text;
              writeEvent('delta', { text: event.delta.text });
            }
          }
          if (fullText.trim()) {
            lastErr = null;
            break;
          }
        } catch (err) {
          lastErr = err;
          if (!fullText.trim() && isRetryableChatError(err)) continue;
          throw err;
        }
      }

      if (lastErr && !fullText.trim()) throw lastErr;
      writeEvent('done', { fullText, model: usedModel });
      res.end();
    } catch (err) {
      const mapped = mapGeminiError(err);
      writeEvent('error', { message: mapped.message });
      res.end();
    }
  });

  // ===== TOPIC EXPLAIN (VIDEO): Free Gemini Structured Outline & Interactive Doubt Solver =====
  app.post('/api/topic-explain/outline', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      topic?: string;
      language?: string;
      level?: string;
    };
    const topic = sanitizeText(body.topic, 300);
    const language = sanitizeText(body.language, 40) || 'hi-IN';
    const level = sanitizeText(body.level, 30) || 'Beginner';
    if (!topic) {
      res.status(400).json({ ok: false, error: 'Please enter a topic to explain.' });
      return;
    }
    const client = getGeminiClient();
    if (!client) {
      res.status(503).json({ ok: false, error: 'GEMINI_API_KEY is not configured.' });
      return;
    }

    const langLabel =
      language === 'hi-IN'
        ? 'natural Hinglish/Hindi (clear, easy to speak & read)'
        : language === 'as-IN'
        ? 'simple Assamese (অসমীয়া) or clear English terms where helpful'
        : language === 'bn-IN'
        ? 'simple Bengali (বাংলা)'
        : 'clear natural English';

    const prompt = `Create a structured educational video lesson plan for the topic: "${topic}".
Target level: ${level}.
Language for title, narration, captions, summary, definitions, and quiz: ${langLabel}.
Return STRICT valid JSON only (no markdown fences, no commentary) matching this exact schema:
{
  "overview": "2-sentence overview of what the student will learn",
  "scenes": [
    {
      "title": "Short scene title (max 6 words)",
      "narration": "Clear natural teacher narration spoken aloud (40-75 words, warm friendly NEHA teacher style)",
      "durationSec": 14,
      "diagramType": "concept_map|flow_steps|comparison|cycle|formula_card|timeline|chart_bars",
      "nodes": ["4 to 5 concise visual labels/points shown on the animated slide"],
      "highlightWords": ["2 to 4 key words"],
      "caption": "Short crisp caption sentence for the bottom of the video",
      "checkpointQuestion": "Optional friendly check-in question on scene 2 and 4 like 'Kya yeh part samajh aaya, ya koi doubt hai?'"
    }
  ],
  "summary": "Concise 2-3 sentence summary",
  "keyPoints": ["4 to 6 key bullet points"],
  "definitions": [{"term": "Term", "meaning": "Simple definition"}],
  "practicalExamples": ["2 to 3 real-life examples"],
  "quiz": [
    {
      "question": "Short MCQ question",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanation": "Why this answer is right"
    }
  ],
  "followUpTopics": ["3 related next topics to learn"]
}
Produce exactly 5 scenes (cover intro, core idea, how it works step-by-step, real-life example, and recap) and 3 quiz questions. Use accurate factual knowledge only.`;

    try {
      const response = await client.interactions.create({
        model: DEFAULT_MODEL,
        input: prompt,
        generation_config: {
          thinking_level: 'minimal',
          max_output_tokens: 2800,
        },
        store: false,
      });

      const raw = (response as unknown as {
        output_text?: string;
        steps?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
      }).output_text
        || (() => {
          const steps = (response as unknown as { steps?: Array<{ content?: Array<{ type?: string; text?: string }> }> }).steps || [];
          for (let i = steps.length - 1; i >= 0; i--) {
            const txt = (steps[i]?.content || []).map((c) => c?.text || '').join('');
            if (txt.trim()) return txt;
          }
          return '';
        })();

      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        res.status(502).json({ ok: false, error: 'Could not parse lesson outline. Please try again.' });
        return;
      }
      const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
      res.json({ ok: true, outline: parsed, model: DEFAULT_MODEL });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status || 502).json({ ok: false, error: mapped.message });
    }
  });

  app.post('/api/topic-explain/doubt', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      topic?: string;
      level?: string;
      language?: string;
      sceneTitle?: string;
      sceneNarration?: string;
      question?: string;
      history?: IncomingHistoryItem[];
    };
    const question = sanitizeText(body.question, 1500);
    if (!question) {
      res.status(400).json({ ok: false, error: 'Please ask your doubt or question first.' });
      return;
    }
    const client = getGeminiClient();
    if (!client) {
      res.status(503).json({ ok: false, error: 'GEMINI_API_KEY is not configured.' });
      return;
    }
    const historyLines = (Array.isArray(body.history) ? body.history : [])
      .slice(-8)
      .map((h) => `${h.role === 'user' ? 'Student' : 'NEHA Teacher'}: ${sanitizeText(h.text, 800)}`)
      .join('\n');

    const sysPrompt =
      `You are NEHA, a warm, patient, encouraging AI teacher pausing an educational video lesson on "${sanitizeText(body.topic, 160)}" (Level: ${sanitizeText(body.level, 30) || 'Beginner'}). ` +
      `Current scene: "${sanitizeText(body.sceneTitle, 120)}". Scene explanation so far: "${sanitizeText(body.sceneNarration, 600)}". ` +
      `Answer the student's doubt in SIMPLER, fresh words with a relatable everyday analogy/example — do NOT just repeat the narration. ` +
      `Language hint: ${sanitizeText(body.language, 30) || 'match the student question'}. Keep answer concise (3-6 sentences) and end by gently asking if the doubt is clear now.`;

    try {
      const response = await client.interactions.create({
        model: DEFAULT_MODEL,
        system_instruction: sysPrompt,
        input: `${historyLines ? `${historyLines}\n\n` : ''}Student doubt: ${question}`,
        generation_config: {
          thinking_level: 'minimal',
          max_output_tokens: 700,
        },
        store: false,
      });
      const answer = (response as unknown as {
        output_text?: string;
        steps?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
      }).output_text
        || (() => {
          const steps = (response as unknown as { steps?: Array<{ content?: Array<{ type?: string; text?: string }> }> }).steps || [];
          for (let i = steps.length - 1; i >= 0; i--) {
            const txt = (steps[i]?.content || []).map((c) => c?.text || '').join('');
            if (txt.trim()) return txt;
          }
          return '';
        })();
      res.json({ ok: true, answer: answer.trim(), model: DEFAULT_MODEL });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status || 502).json({ ok: false, error: mapped.message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, HOST, () => {
    console.log(`NEHA AI server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start NEHA AI server:', err);
  process.exit(1);
});
