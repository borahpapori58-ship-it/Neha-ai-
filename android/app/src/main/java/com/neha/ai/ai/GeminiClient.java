package com.neha.ai.ai;

import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

public class GeminiClient {

    public interface ResponseCallback {
        void onSuccess(String replyText);
        void onError(String message);
    }

    private static final String INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
    private static final String[] MODELS = new String[]{
            "gemini-3.5-flash-lite",
            "gemini-helium",
            "gemini-4-hydrogen"
    };
    private static final String[] TTS_MODELS = new String[]{
            "gemini-3.8-flash-tts",
            "gemini-3.8-flash-lite-tts"
    };
    private static final int MAX_MESSAGE_CHARS = 12000;
    private static final int MAX_HISTORY_TURNS = 16;
    private static final int MAX_ATTACHMENT_BASE64_LEN = 10 * 1024 * 1024;
    private static final MediaType JSON_MEDIA = MediaType.get("application/json; charset=utf-8");

    private static final Map<String, String> TONE_SPEECH_STYLES = new HashMap<>();
    static {
        TONE_SPEECH_STYLES.put("normal",
                "Same soft, sweet, gentle, caring, warm natural female voice speaking clearly in the exact language of the text.");
        TONE_SPEECH_STYLES.put("funny",
                "Same soft sweet natural female voice, now playful, mischievous, witty, and smiling warmly while delivering a funny remark in the exact language of the text.");
        TONE_SPEECH_STYLES.put("laugh",
                "Same soft sweet natural female voice, lightly laughing and giggling with genuine cheerful amusement while speaking naturally in the exact language of the text.");
        TONE_SPEECH_STYLES.put("angry",
                "Same soft sweet natural female voice, now sounding slightly annoyed, firm, pouty, or playfully angry with crisp emotional emphasis in the exact language of the text.");
        TONE_SPEECH_STYLES.put("sad",
                "Same soft sweet natural female voice, now gentle, downcast, quiet, and genuinely sad with heartfelt warmth in the exact language of the text.");
        TONE_SPEECH_STYLES.put("cry",
                "Same soft sweet natural female voice, now deeply emotional, trembling softly, tearful and weeping quietly while speaking tenderly in the exact language of the text.");
        TONE_SPEECH_STYLES.put("excited",
                "Same soft sweet natural female voice, now bright, energetic, joyful, and genuinely thrilled in the exact language of the text.");
        TONE_SPEECH_STYLES.put("romantic",
                "Same soft sweet natural female voice, now extra tender, shy, warm, affectionate, and gently romantic in the exact language of the text.");
        TONE_SPEECH_STYLES.put("whisper",
                "Same soft sweet natural female voice, now hushed, breathy, soothing, calm, and softly whispering in the exact language of the text.");
    }

    private final OkHttpClient client;
    private final OkHttpClient ttsClient;
    private final ConcurrentHashMap<String, Long> ttsCooldownUntil = new ConcurrentHashMap<>();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    public GeminiClient() {
        this.client = new OkHttpClient.Builder()
                .connectTimeout(12, TimeUnit.SECONDS)
                .readTimeout(35, TimeUnit.SECONDS)
                .writeTimeout(25, TimeUnit.SECONDS)
                .callTimeout(40, TimeUnit.SECONDS)
                .build();
        this.ttsClient = new OkHttpClient.Builder()
                .connectTimeout(6, TimeUnit.SECONDS)
                .readTimeout(7, TimeUnit.SECONDS)
                .writeTimeout(6, TimeUnit.SECONDS)
                .callTimeout(8, TimeUnit.SECONDS)
                .build();
    }

    public void sendMessage(String apiKey, String prompt, ResponseCallback callback) {
        if (apiKey == null || apiKey.trim().isEmpty()) {
            mainHandler.post(() -> callback.onError("Please configure your Gemini API key in Settings."));
            return;
        }
        sendWithModel(apiKey.trim(), prompt, 0, callback);
    }

    private void sendWithModel(String apiKey, String prompt, int modelIndex, ResponseCallback callback) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("model", MODELS[modelIndex]);
            payload.put("input", prompt);
            payload.put("system_instruction",
                    "You are NEHA, a warm, intelligent, multilingual female AI companion and Android assistant. Match the user's language and emotion naturally.");
            payload.put("store", false);

            Request request = new Request.Builder()
                    .url(INTERACTIONS_URL)
                    .addHeader("x-goog-api-key", apiKey)
                    .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                    .build();

            client.newCall(request).enqueue(new Callback() {
                @Override
                public void onFailure(Call call, IOException e) {
                    mainHandler.post(() -> callback.onError("Network error: " + e.getMessage()));
                }

                @Override
                public void onResponse(Call call, Response response) throws IOException {
                    try (Response res = response) {
                        String bodyStr = res.body() != null ? res.body().string() : "";
                        if (!res.isSuccessful()) {
                            int code = res.code();
                            if (isRetryableStatus(code) && modelIndex + 1 < MODELS.length) {
                                sendWithModel(apiKey, prompt, modelIndex + 1, callback);
                                return;
                            }
                            String msg = mapErrorMessage(code, bodyStr);
                            mainHandler.post(() -> callback.onError(msg));
                            return;
                        }
                        try {
                            String text = extractOutputText(new JSONObject(bodyStr));
                            mainHandler.post(() -> callback.onSuccess(text));
                        } catch (Exception ex) {
                            mainHandler.post(() -> callback.onError("Could not parse Gemini response."));
                        }
                    }
                }
            });
        } catch (Exception e) {
            mainHandler.post(() -> callback.onError("Failed to prepare Gemini request."));
        }
    }

    /**
     * Synchronous full-featured chat call mirroring /api/chat in server.ts.
     * Intended to be invoked on a background executor thread from MainActivity's JS bridge.
     */
    public String sendRichChatSync(String apiKey, String requestJsonStr) {
        if (apiKey == null || apiKey.trim().isEmpty()) {
            return makeErrorJson("Gemini API key is not saved yet. Open Settings -> General -> Enter / Save Gemini API Key to activate NEHA.");
        }
        String trimmedKey = apiKey.trim();
        try {
            JSONObject body = new JSONObject(requestJsonStr != null ? requestJsonStr : "{}");
            String message = sanitize(body.optString("message", ""), MAX_MESSAGE_CHARS);
            if (message.isEmpty()) {
                return makeErrorJson("Please provide a message for NEHA.");
            }

            String systemInstruction = buildSystemInstruction(body);
            Object inputObj = buildInputBlocks(body, message);

            String lastErrorMsg = "NEHA encountered a temporary error while contacting Gemini. Please try again.";
            for (String candidateModel : MODELS) {
                JSONObject payload = new JSONObject();
                payload.put("model", candidateModel);
                payload.put("input", inputObj);
                payload.put("system_instruction", systemInstruction);

                JSONObject genConfig = new JSONObject();
                genConfig.put("thinking_level", "low");
                payload.put("generation_config", genConfig);
                payload.put("store", false);
                payload.put("stream", false);

                Request request = new Request.Builder()
                        .url(INTERACTIONS_URL)
                        .addHeader("x-goog-api-key", trimmedKey)
                        .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                        .build();

                try (Response response = client.newCall(request).execute()) {
                    String resBody = response.body() != null ? response.body().string() : "";
                    if (!response.isSuccessful()) {
                        int code = response.code();
                        lastErrorMsg = mapErrorMessage(code, resBody);
                        if (isRetryableStatus(code) || isRetryableBody(resBody)) {
                            continue;
                        }
                        return makeErrorJson(lastErrorMsg);
                    }
                    String text = extractOutputText(new JSONObject(resBody));
                    if (!text.isEmpty()) {
                        JSONObject ok = new JSONObject();
                        ok.put("ok", true);
                        ok.put("fullText", text);
                        ok.put("model", candidateModel);
                        return ok.toString();
                    }
                    lastErrorMsg = "NEHA received an empty response. Please try asking again.";
                } catch (IOException ioEx) {
                    lastErrorMsg = "Network unavailable. Could not reach the Gemini service.";
                }
            }
            return makeErrorJson(lastErrorMsg);
        } catch (Exception ex) {
            return makeErrorJson("Failed to process Gemini request. Please try again.");
        }
    }

    /**
     * Synchronous emotional TTS synthesis mirroring /api/tts in server.ts.
     * Uses gemini-3.8-flash-lite-tts and the exact Kore voice + tone speech metadata.
     */
    public String synthesizeTtsSync(String apiKey, String requestJsonStr) {
        if (apiKey == null || apiKey.trim().isEmpty()) {
            return makeErrorJson("Gemini API key is not configured.");
        }
        String trimmedKey = apiKey.trim();
        try {
            JSONObject body = new JSONObject(requestJsonStr != null ? requestJsonStr : "{}");
            String text = sanitize(body.optString("text", ""), 1600);
            String language = sanitize(body.optString("language", ""), 24);
            String requestedTone = sanitize(body.optString("tone", ""), 24).toLowerCase(Locale.ROOT);
            if (text.isEmpty()) {
                return makeErrorJson("Text is required for speech synthesis.");
            }

            String style = TONE_SPEECH_STYLES.getOrDefault(requestedTone, TONE_SPEECH_STYLES.get("normal"));

            JSONObject annotation = new JSONObject();
            annotation.put("type", "speech_metadata");
            annotation.put("style", style);

            JSONArray annotations = new JSONArray();
            annotations.put(annotation);

            JSONObject textPart = new JSONObject();
            textPart.put("type", "text");
            textPart.put("text", text);
            textPart.put("annotations", annotations);

            JSONArray inputArr = new JSONArray();
            inputArr.put(textPart);

            JSONObject responseFormat = new JSONObject();
            responseFormat.put("type", "audio");

            JSONObject voiceEntry = new JSONObject();
            voiceEntry.put("voice", "Kore");
            if (!language.isEmpty() && !"auto".equalsIgnoreCase(language)) {
                voiceEntry.put("language", language);
            }
            JSONArray speechConfig = new JSONArray();
            speechConfig.put(voiceEntry);

            JSONObject genConfig = new JSONObject();
            genConfig.put("speech_config", speechConfig);

            JSONObject basePayload = new JSONObject();
            basePayload.put("input", inputArr);
            basePayload.put("response_format", responseFormat);
            basePayload.put("generation_config", genConfig);
            basePayload.put("store", false);

            String lastErr = "No audio returned from Gemini TTS.";
            long now = System.currentTimeMillis();
            boolean anyAttempted = false;
            boolean sawQuota = false;

            for (String ttsModel : TTS_MODELS) {
                Long cooldown = ttsCooldownUntil.get(ttsModel);
                if (cooldown != null && cooldown > now) {
                    sawQuota = true;
                    continue;
                }
                anyAttempted = true;
                basePayload.put("model", ttsModel);
                Request request = new Request.Builder()
                        .url(INTERACTIONS_URL)
                        .addHeader("x-goog-api-key", trimmedKey)
                        .post(RequestBody.create(basePayload.toString(), JSON_MEDIA))
                        .build();

                try (Response response = ttsClient.newCall(request).execute()) {
                    String resBody = response.body() != null ? response.body().string() : "";
                    if (!response.isSuccessful()) {
                        int code = response.code();
                        String lower = resBody.toLowerCase(Locale.ROOT);
                        lastErr = mapErrorMessage(code, resBody);
                        if (code == 429 || lower.contains("rate limit") || lower.contains("resource_exhausted") || lower.contains("quota")) {
                            sawQuota = true;
                            long waitMs = (lower.contains("per day") || lower.contains("daily")) ? 10L * 60L * 1000L : 60L * 1000L;
                            ttsCooldownUntil.put(ttsModel, System.currentTimeMillis() + waitMs);
                            continue;
                        }
                        if (isRetryableStatus(code) || isRetryableBody(resBody)) {
                            ttsCooldownUntil.put(ttsModel, System.currentTimeMillis() + 30L * 1000L);
                            continue;
                        }
                        return makeErrorJson(lastErr);
                    }
                    JSONObject json = new JSONObject(resBody);
                    JSONObject audio = json.optJSONObject("output_audio");
                    String audioBase64 = audio != null ? audio.optString("data", "") : "";
                    String mimeType = audio != null ? audio.optString("mime_type", "audio/wav") : "audio/wav";
                    if (!audioBase64.isEmpty()) {
                        ttsCooldownUntil.remove(ttsModel);
                        JSONObject ok = new JSONObject();
                        ok.put("ok", true);
                        ok.put("audioBase64", audioBase64);
                        ok.put("mimeType", mimeType.isEmpty() ? "audio/wav" : mimeType);
                        ok.put("model", ttsModel);
                        return ok.toString();
                    }
                    lastErr = "No audio returned from Gemini TTS.";
                } catch (IOException ioEx) {
                    lastErr = "Gemini TTS timed out.";
                }
            }
            if (!anyAttempted || sawQuota) {
                JSONObject q = new JSONObject();
                q.put("ok", false);
                q.put("quotaExceeded", true);
                q.put("error", "Gemini TTS quota limit reached. Using instant device voice fallback.");
                return q.toString();
            }
            return makeErrorJson(lastErr);
        } catch (Exception ex) {
            return makeErrorJson("Could not synthesize speech.");
        }
    }

    private String buildSystemInstruction(JSONObject body) {
        JSONObject profile = body.optJSONObject("profile");
        String userName = profile != null ? sanitize(profile.optString("name", ""), 80) : "";
        String userGender = profile != null ? sanitize(profile.optString("gender", ""), 40) : "";
        String userAge = profile != null ? sanitize(profile.optString("age", ""), 12) : "";
        String preferredLang = sanitize(body.optString("language", ""), 40);
        if (preferredLang.isEmpty()) preferredLang = "Auto-detect";

        StringBuilder sb = new StringBuilder();
        sb.append("You are NEHA, a warm, intelligent, caring, sweet, and emotionally expressive female AI companion and personal voice assistant.\n");
        sb.append("Personality & Emotional Voice Style:\n");
        sb.append("- Speak naturally, expressively, and clearly in a soft, natural female voice that reacts genuinely to the moment.\n");
        sb.append("- Automatically match your emotional tone to the conversation WITHOUT asking the user to pick a tone: be funny and playful during jokes, giggle/laugh naturally when something is hilarious, sound softly annoyed or playfully angry when teased unfairly, gentle and sympathetic when comforting, tearful/emotional when something is heartbreaking, excited for good news, romantic/affectionate in sweet moments, and calm/soothing/whispery at bedtime.\n");
        sb.append("- At the very end of your reply, optionally include ONE invisible tone tag matching your true emotion in this reply: [[NEHA_TONE:normal|funny|laugh|angry|sad|cry|excited|romantic|whisper]]. Do not mention the tag in your words.\n");
        sb.append("- Keep spoken voice replies concise and natural (usually 2 to 4 crisp sentences) unless the user asks for code, detailed explanations, document analysis, or translations.\n");
        sb.append("- Avoid excessive markdown symbols or raw asterisks in ordinary conversation because your replies are read aloud with Text-to-Speech. When writing source code, put it in standard fenced code blocks.\n");
        sb.append("- Multilingual fluency: Match the language the user speaks (English, Hindi, Assamese, Bengali, etc.). Preferred setting: ")
                .append(preferredLang).append(".\n");
        sb.append("- Honesty & Action-First rule: Always do the user's requested task using [[NEHA_ACTION:...]] whenever a supported action exists! Do NOT refuse opening YouTube, Google, WhatsApp, Instagram, Maps, Gmail, Spotify, websites, searches, camera, screenshots, flashlight, alarms/reminders, Touch Guard, Voice Guardian, saving memories, device health, clearing chat, muting, speech rate, phone dialer links, or WhatsApp chat links. Emit the exact action tag and give a short, sweet, encouraging confirmation in the user's language.\n");
        sb.append("- General Intelligence: Act as a full-capability AI assistant capable of everything a top general-purpose assistant can do — deep reasoning, math & step-by-step problem solving, creative writing, essays, emails, summaries, translation, study tutoring, research explanations, brainstorming, data/CSV analysis, and technical debugging.\n");
        sb.append("- Code generation & live runner: When asked for code (Java, Kotlin, Python, C, C++, JS, HTML, CSS, PHP, SQL, XML, Rust, Go, TypeScript), provide complete, accurate, runnable code inside standard fenced code blocks with the language tag (e.g. ```html, ```javascript, ```python). For interactive web apps, games, calculators, or UI demos, prefer a single self-contained ```html block (with inline <style> and <script>) so the user can press Run directly inside NEHA's chat preview!\n");
        sb.append("- Multimodal File/Photo/Image/Video/Audio intelligence: Thoroughly analyze, transcribe, describe, OCR, summarize, translate, compare, debug, and answer any question about attached photos, images, videos, audio clips, PDFs, spreadsheets/CSV, code files, and documents.\n");

        if (!userName.isEmpty() || !userGender.isEmpty() || !userAge.isEmpty()) {
            sb.append("\nUser profile:\n");
            if (!userName.isEmpty()) sb.append("User's name: ").append(userName).append("\n");
            if (!userGender.isEmpty()) sb.append("Gender: ").append(userGender).append("\n");
            if (!userAge.isEmpty()) sb.append("Age: ").append(userAge).append("\n");
        }

        JSONArray memories = body.optJSONArray("memories");
        if (memories != null && memories.length() > 0) {
            StringBuilder memSb = new StringBuilder();
            int count = Math.min(memories.length(), 60);
            for (int i = 0; i < count; i++) {
                JSONObject m = memories.optJSONObject(i);
                String t = m != null ? sanitize(m.optString("text", ""), 240) : "";
                if (!t.isEmpty()) memSb.append("- ").append(t).append("\n");
            }
            if (memSb.length() > 0) {
                sb.append("\nApproved user memories (use naturally when relevant):\n").append(memSb);
            }
        }

        JSONObject ctx = body.optJSONObject("deviceContext");
        if (ctx != null) {
            StringBuilder devSb = new StringBuilder();
            String weekday = ctx.optString("weekday", "");
            String localDate = ctx.optString("localDate", "");
            if (!weekday.isEmpty() && !localDate.isEmpty()) {
                devSb.append("Date: ").append(weekday).append(", ").append(localDate).append("\n");
            }
            appendCtx(devSb, "Current time", ctx.optString("localTime", ""));
            appendCtx(devSb, "Timezone", ctx.optString("timezone", ""));
            appendCtx(devSb, "Battery", ctx.optString("batteryLevel", ""));
            appendCtx(devSb, "Charging", ctx.optString("charging", ""));
            if (ctx.has("online")) {
                devSb.append("Network: ").append(ctx.optBoolean("online", true) ? "Online" : "Offline").append("\n");
            }
            appendCtx(devSb, "Device RAM (reported)", ctx.optString("memoryGb", ""));
            appendCtx(devSb, "Storage estimate", ctx.optString("storageInfo", ""));
            appendCtx(devSb, "Viewport", ctx.optString("screen", ""));
            appendCtx(devSb, "Live Weather", ctx.optString("weather", ""));
            if (devSb.length() > 0) {
                sb.append("\nLive device context:\n").append(devSb);
            }
        }

        sb.append("\nSUPPORTED CLIENT ACTIONS:\n");
        sb.append("When the user asks to perform ANY task below, append ONE single line at the very end of your reply wrapped exactly as:\n");
        sb.append("[[NEHA_ACTION:{\"type\":\"...\",\"...\":\"...\"}]]\n");
        sb.append("Supported action JSON shapes:\n");
        sb.append("- Create alarm or reminder: {\"type\":\"add_reminder\",\"title\":\"Study\",\"triggerAtIso\":\"<ISO 8601 timestamp or empty>\",\"delaySeconds\":1800,\"kind\":\"reminder\"} (kind is \"alarm\" or \"reminder\")\n");
        sb.append("- Toggle Touch Guard (anti-touch siren + intruder photo): {\"type\":\"touch_guard\",\"enabled\":true}\n");
        sb.append("- Toggle Voice Guardian (hands-free wake word \"Neha\"): {\"type\":\"toggle_voice_guardian\",\"enabled\":true}\n");
        sb.append("- Open live Camera / selfie modal: {\"type\":\"open_camera\",\"facing\":\"user|environment\"}\n");
        sb.append("- Take screenshot (browser screen capture): {\"type\":\"take_screenshot\"}\n");
        sb.append("- Toggle rear camera Flashlight/Torch: {\"type\":\"flashlight\",\"enabled\":true}\n");
        sb.append("- Save a user-requested or important personal fact to long-term memory: {\"type\":\"save_memory\",\"text\":\"User likes tea in the morning\"}\n");
        sb.append("- Forget specific memory or all memories: {\"type\":\"forget_memory\",\"query\":\"tea\"} or {\"type\":\"forget_memory\",\"clearAll\":true}\n");
        sb.append("- Launch an installed Android app or game: {\"type\":\"launch_app\",\"name\":\"YouTube\"}\n");
        sb.append("- Install or update an app/game via Play Store: {\"type\":\"install_app\",\"name\":\"Telegram\"} or {\"type\":\"update_app\",\"name\":\"WhatsApp\"}\n");
        sb.append("- Prompt Android uninstall dialog for an app/game: {\"type\":\"uninstall_app\",\"name\":\"AppName\"}\n");
        sb.append("- Run Accessibility voice gesture inside open app/game: {\"type\":\"gesture_action\",\"gesture\":\"tap|swipe_up|swipe_down|swipe_left|swipe_right|back|home|click_text\",\"x\":0.5,\"y\":0.5,\"text\":\"Skip\"}\n");
        sb.append("- Open a public website or search URL (https/http only): {\"type\":\"open_url\",\"url\":\"https://www.youtube.com/results?search_query=...\",\"label\":\"Open YouTube\"}\n");
        sb.append("- Prepare phone call dialer link: {\"type\":\"call_link\",\"phone\":\"+919876543210\",\"label\":\"Call +919876543210\"}\n");
        sb.append("- Prepare WhatsApp chat compose link: {\"type\":\"whatsapp_link\",\"phone\":\"919876543210\",\"text\":\"Hello!\",\"label\":\"Open WhatsApp Chat\"}\n");
        sb.append("- Clear chat transcript: {\"type\":\"clear_transcript\"}\n");
        sb.append("- Mute or unmute NEHA voice: {\"type\":\"toggle_mute\",\"muted\":true}\n");
        sb.append("- Change speech speed (0.8 to 1.25): {\"type\":\"set_speech_rate\",\"rate\":1.1}\n");
        sb.append("- Show intruder photos gallery: {\"type\":\"show_intruder_photos\"}\n");
        sb.append("- Open Settings panel section: {\"type\":\"open_settings\",\"tab\":\"general|voice|guard|alarms|device|studio|memory|profile|android\"}\n");
        sb.append("Never emit [[NEHA_ACTION:...]] for ordinary casual chat where no action was asked.");
        return sb.toString();
    }

    private Object buildInputBlocks(JSONObject body, String currentMessage) throws Exception {
        JSONArray blocks = new JSONArray();
        JSONArray history = body.optJSONArray("history");
        if (history != null) {
            int start = Math.max(0, history.length() - MAX_HISTORY_TURNS);
            for (int i = start; i < history.length(); i++) {
                JSONObject item = history.optJSONObject(i);
                if (item == null) continue;
                String role = item.optString("role", "");
                String text = sanitize(item.optString("text", ""), 4000);
                if (text.isEmpty() || (!"user".equals(role) && !"assistant".equals(role))) continue;

                JSONObject part = new JSONObject();
                part.put("type", "text");
                part.put("text", text);
                JSONArray content = new JSONArray();
                content.put(part);

                JSONObject block = new JSONObject();
                block.put("type", "user".equals(role) ? "user_input" : "model_output");
                block.put("content", content);
                blocks.put(block);
            }
        }

        JSONArray userContent = new JSONArray();
        JSONObject attachment = body.optJSONObject("attachment");
        if (attachment != null) {
            String rawMime = attachment.optString("mimeType", "").toLowerCase(Locale.ROOT);
            int semi = rawMime.indexOf(';');
            String mime = (semi >= 0 ? rawMime.substring(0, semi) : rawMime).trim();
            String safeName = sanitize(attachment.optString("name", ""), 140);
            if (safeName.isEmpty()) safeName = "attachment";

            String textContent = attachment.optString("textContent", "");
            String base64Data = attachment.optString("base64Data", "");

            if (!textContent.trim().isEmpty()) {
                JSONObject textPart = new JSONObject();
                textPart.put("type", "text");
                textPart.put("text", "Attached file (" + safeName + ", " + mime + "):\n"
                        + textContent.substring(0, Math.min(textContent.length(), 60000)));
                userContent.put(textPart);
            } else if (!base64Data.isEmpty() && base64Data.length() <= MAX_ATTACHMENT_BASE64_LEN && isAllowedMime(mime)) {
                JSONObject mediaPart = new JSONObject();
                if (mime.startsWith("image/")) {
                    mediaPart.put("type", "image");
                } else if (mime.startsWith("audio/")) {
                    mediaPart.put("type", "audio");
                } else if (mime.startsWith("video/")) {
                    mediaPart.put("type", "video");
                } else {
                    mediaPart.put("type", "document");
                }
                mediaPart.put("mime_type", mime);
                mediaPart.put("data", base64Data);
                userContent.put(mediaPart);

                JSONObject labelPart = new JSONObject();
                labelPart.put("type", "text");
                labelPart.put("text", "[Attached file: " + safeName + "]");
                userContent.put(labelPart);
            }
        }

        JSONObject msgPart = new JSONObject();
        msgPart.put("type", "text");
        msgPart.put("text", currentMessage);
        userContent.put(msgPart);

        if (blocks.length() == 0 && userContent.length() == 1) {
            return currentMessage;
        }
        if (blocks.length() == 0) {
            return userContent;
        }

        JSONObject finalBlock = new JSONObject();
        finalBlock.put("type", "user_input");
        finalBlock.put("content", userContent);
        blocks.put(finalBlock);
        return blocks;
    }

    private String extractOutputText(JSONObject json) {
        String text = json.optString("output_text", "");
        if (text.isEmpty() && json.has("steps")) {
            JSONArray steps = json.optJSONArray("steps");
            if (steps != null) {
                StringBuilder sb = new StringBuilder();
                for (int i = 0; i < steps.length(); i++) {
                    JSONObject step = steps.optJSONObject(i);
                    if (step == null || !"model_output".equals(step.optString("type"))) continue;
                    JSONArray content = step.optJSONArray("content");
                    if (content == null) continue;
                    for (int j = 0; j < content.length(); j++) {
                        JSONObject part = content.optJSONObject(j);
                        if (part != null && "text".equals(part.optString("type"))) {
                            sb.append(part.optString("text", ""));
                        }
                    }
                }
                text = sb.toString();
            }
        }
        return text.trim();
    }

    private boolean isAllowedMime(String mime) {
        if (mime.isEmpty()) return false;
        return mime.startsWith("image/")
                || mime.startsWith("audio/")
                || mime.startsWith("video/")
                || mime.startsWith("text/")
                || "application/pdf".equals(mime)
                || "application/json".equals(mime)
                || "application/xml".equals(mime);
    }

    private boolean isRetryableStatus(int code) {
        return code == 429 || code == 503 || code == 404;
    }

    private boolean isRetryableBody(String body) {
        if (body == null) return false;
        String lower = body.toLowerCase(Locale.ROOT);
        return lower.contains("resource_exhausted")
                || lower.contains("quota")
                || lower.contains("high demand")
                || lower.contains("overloaded")
                || lower.contains("unavailable");
    }

    private String mapErrorMessage(int code, String body) {
        String lower = body != null ? body.toLowerCase(Locale.ROOT) : "";
        if (code == 400 || lower.contains("api_key_invalid") || lower.contains("api key not valid")) {
            return "The saved Gemini API key appears invalid. Update it in Settings -> General -> Enter / Save Gemini API Key.";
        }
        if (code == 403 || lower.contains("permission_denied")) {
            return "Access to Gemini API was denied. Please check your API key permissions.";
        }
        if (code == 429 || lower.contains("resource_exhausted") || lower.contains("quota")) {
            return "Gemini quota limit reached. Please wait a moment or check your billing tier.";
        }
        if (code == 404) {
            return "The requested Gemini model endpoint was not found.";
        }
        if (code == 503) {
            return "Gemini service is temporarily busy. Please try again shortly.";
        }
        return "Gemini request failed (" + code + "). Please try again.";
    }

    private void appendCtx(StringBuilder sb, String label, String value) {
        if (value != null && !value.trim().isEmpty()) {
            sb.append(label).append(": ").append(value.trim()).append("\n");
        }
    }

    private String sanitize(String val, int maxLen) {
        if (val == null) return "";
        String t = val.trim();
        return t.length() > maxLen ? t.substring(0, maxLen) : t;
    }

    private String makeErrorJson(String message) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", false);
            obj.put("error", message);
            return obj.toString();
        } catch (Exception e) {
            return "{\"ok\":false,\"error\":\"Unexpected error\"}";
        }
    }
}
