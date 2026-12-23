import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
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
const MAX_ATTACHMENT_BASE64_LEN = 10 * 1024 * 1024; // ~7.5MB decoded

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
  app.use(express.json({ limit: '12mb' }));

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
      res.status(413).json({ error: 'Attachment exceeds the 7.5 MB limit.' });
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
              thinking_level: 'low',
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

  const ttsCooldownUntil = new Map<string, number>();

  const parseRetryDelayMs = (errText: string): number => {
    const lower = errText.toLowerCase();
    // Cap cooldown to 10 minutes so upgraded quota/billing resumes automatically soon
    if (lower.includes('per day') || lower.includes('daily')) {
      return 10 * 60 * 1000;
    }
    const match = lower.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/);
    if (match && (match[1] || match[2] || match[3])) {
      const hours = Number(match[1] || 0);
      const mins = Number(match[2] || 0);
      const secs = Number(match[3] || 0);
      const totalMs = (hours * 3600 + mins * 60 + secs) * 1000;
      if (totalMs > 0) return Math.min(totalMs, 10 * 60 * 1000);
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

    const TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];
    const now = Date.now();
    const activeModels = TTS_MODELS.filter((m) => (ttsCooldownUntil.get(m) ?? 0) <= now);
    if (activeModels.length === 0) {
      res.status(429).json({
        quotaExceeded: true,
        retryAfterMs: Math.max(
          5000,
          Math.min(...TTS_MODELS.map((m) => (ttsCooldownUntil.get(m) ?? now) - now))
        ),
        error: 'Gemini TTS quota limit reached. Using instant device voice fallback.',
      });
      return;
    }

    try {
      const speechConfig: Array<{ voice: string; language?: string }> = [
        language && language !== 'auto'
          ? { voice: 'Kore', language }
          : { voice: 'Kore' },
      ];

      let lastStatus = 502;
      let lastErrMsg = 'No audio returned from Gemini TTS.';
      let sawQuota = false;

      for (const ttsModel of activeModels) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 7500);
          let upstream: globalThis.Response;
          try {
            upstream = await fetch(
              'https://generativelanguage.googleapis.com/v1beta/interactions',
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': apiKey,
                  'User-Agent': 'aistudio-build',
                },
                body: JSON.stringify({
                  model: ttsModel,
                  input: [
                    {
                      type: 'text',
                      text,
                      annotations: [
                        {
                          type: 'speech_metadata',
                          style,
                        },
                      ],
                    },
                  ],
                  response_format: { type: 'audio' },
                  generation_config: {
                    speech_config: speechConfig,
                  },
                  store: false,
                }),
                signal: controller.signal,
              }
            );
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
              ttsCooldownUntil.set(ttsModel, Date.now() + parseRetryDelayMs(errBody));
              lastErrMsg = 'Gemini TTS quota limit reached. Using instant device voice fallback.';
              continue;
            }
            if (
              upstream.status === 503 ||
              upstream.status === 404 ||
              lower.includes('unavailable') ||
              lower.includes('overloaded')
            ) {
              ttsCooldownUntil.set(ttsModel, Date.now() + 30 * 1000);
              lastErrMsg = 'Gemini TTS temporarily unavailable.';
              continue;
            }
            const mapped = mapGeminiError(new Error(errBody || `HTTP ${upstream.status}`));
            res.status(mapped.status).json({ error: mapped.message });
            return;
          }

          const json = (await upstream.json()) as {
            output_audio?: { data?: string; mime_type?: string };
          };
          const audio = json.output_audio;
          if (audio?.data) {
            ttsCooldownUntil.delete(ttsModel);
            res.json({
              audioBase64: audio.data,
              mimeType: audio.mime_type || 'audio/wav',
              model: ttsModel,
            });
            return;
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
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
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
