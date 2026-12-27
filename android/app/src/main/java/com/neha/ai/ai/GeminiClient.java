package com.neha.ai.ai;

import android.os.Handler;
import android.os.Looper;
import android.util.Base64;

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
            "gemini-3.8-flash-lite-tts",
            "gemini-3.1-flash-tts-preview",
            "gemini-2.5-flash-preview-tts"
    };
    private static final int MAX_MESSAGE_CHARS = 12000;
    private static final int MAX_HISTORY_TURNS = 16;
    private static final int MAX_ATTACHMENT_BASE64_LEN = 100 * 1024 * 1024;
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
    private final OkHttpClient mediaClient;
    private final ConcurrentHashMap<String, Long> ttsCooldownUntil = new ConcurrentHashMap<>();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    public GeminiClient() {
        this.client = new OkHttpClient.Builder()
                .connectTimeout(8, TimeUnit.SECONDS)
                .readTimeout(18, TimeUnit.SECONDS)
                .writeTimeout(15, TimeUnit.SECONDS)
                .callTimeout(22, TimeUnit.SECONDS)
                .build();
        this.ttsClient = new OkHttpClient.Builder()
                .connectTimeout(7, TimeUnit.SECONDS)
                .readTimeout(10, TimeUnit.SECONDS)
                .writeTimeout(7, TimeUnit.SECONDS)
                .callTimeout(12, TimeUnit.SECONDS)
                .build();
        this.mediaClient = new OkHttpClient.Builder()
                .connectTimeout(10, TimeUnit.SECONDS)
                .readTimeout(90, TimeUnit.SECONDS)
                .writeTimeout(25, TimeUnit.SECONDS)
                .callTimeout(95, TimeUnit.SECONDS)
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
                genConfig.put("thinking_level", "minimal");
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

    private String extractRateSuffix(String mimeType, int fallback) {
        if (mimeType == null) return String.valueOf(fallback);
        String lower = mimeType.toLowerCase(Locale.ROOT);
        int idx = lower.indexOf("rate=");
        if (idx >= 0) {
            StringBuilder digits = new StringBuilder();
            for (int i = idx + 5; i < lower.length(); i++) {
                char c = lower.charAt(i);
                if (c >= '0' && c <= '9') digits.append(c);
                else break;
            }
            if (digits.length() > 0) return digits.toString();
        }
        return String.valueOf(fallback);
    }

    private byte[] wrapPcmAsWav(byte[] pcm, int sampleRate, int channels, int bitsPerSample) {
        int byteRate = (sampleRate * channels * bitsPerSample) / 8;
        int blockAlign = (channels * bitsPerSample) / 8;
        int totalDataLen = 36 + pcm.length;
        byte[] out = new byte[44 + pcm.length];
        out[0] = 'R'; out[1] = 'I'; out[2] = 'F'; out[3] = 'F';
        out[4] = (byte) (totalDataLen & 0xff);
        out[5] = (byte) ((totalDataLen >> 8) & 0xff);
        out[6] = (byte) ((totalDataLen >> 16) & 0xff);
        out[7] = (byte) ((totalDataLen >> 24) & 0xff);
        out[8] = 'W'; out[9] = 'A'; out[10] = 'V'; out[11] = 'E';
        out[12] = 'f'; out[13] = 'm'; out[14] = 't'; out[15] = ' ';
        out[16] = 16; out[17] = 0; out[18] = 0; out[19] = 0;
        out[20] = 1; out[21] = 0; // PCM
        out[22] = (byte) (channels & 0xff); out[23] = (byte) ((channels >> 8) & 0xff);
        out[24] = (byte) (sampleRate & 0xff);
        out[25] = (byte) ((sampleRate >> 8) & 0xff);
        out[26] = (byte) ((sampleRate >> 16) & 0xff);
        out[27] = (byte) ((sampleRate >> 24) & 0xff);
        out[28] = (byte) (byteRate & 0xff);
        out[29] = (byte) ((byteRate >> 8) & 0xff);
        out[30] = (byte) ((byteRate >> 16) & 0xff);
        out[31] = (byte) ((byteRate >> 24) & 0xff);
        out[32] = (byte) (blockAlign & 0xff); out[33] = (byte) ((blockAlign >> 8) & 0xff);
        out[34] = (byte) (bitsPerSample & 0xff); out[35] = (byte) ((bitsPerSample >> 8) & 0xff);
        out[36] = 'd'; out[37] = 'a'; out[38] = 't'; out[39] = 'a';
        out[40] = (byte) (pcm.length & 0xff);
        out[41] = (byte) ((pcm.length >> 8) & 0xff);
        out[42] = (byte) ((pcm.length >> 16) & 0xff);
        out[43] = (byte) ((pcm.length >> 24) & 0xff);
        System.arraycopy(pcm, 0, out, 44, pcm.length);
        return out;
    }

    private JSONObject buildOkAudioJson(String rawBase64, String mimeType, int sampleRateHint, int channelsHint, String modelName) throws Exception {
        byte[] raw = Base64.decode(rawBase64, Base64.DEFAULT);
        boolean isRiffWav = raw.length >= 12
                && raw[0] == 'R' && raw[1] == 'I' && raw[2] == 'F' && raw[3] == 'F'
                && raw[8] == 'W' && raw[9] == 'A' && raw[10] == 'V' && raw[11] == 'E';
        String lowerMime = mimeType != null ? mimeType.toLowerCase(Locale.ROOT) : "audio/wav";
        String outBase64 = rawBase64;
        String outMime = isRiffWav ? "audio/wav" : (mimeType != null && !mimeType.isEmpty() ? mimeType : "audio/wav");

        if (!isRiffWav && (lowerMime.contains("l16") || lowerMime.contains("pcm"))) {
            int rate = sampleRateHint > 0 ? sampleRateHint : 24000;
            if (sampleRateHint <= 0) {
                try {
                    rate = Integer.parseInt(extractRateSuffix(lowerMime, 24000));
                } catch (Exception ignored) {
                    rate = 24000;
                }
            }
            int ch = channelsHint > 0 ? channelsHint : 1;
            byte[] wav = wrapPcmAsWav(raw, rate, ch, 16);
            outBase64 = Base64.encodeToString(wav, Base64.NO_WRAP);
            outMime = "audio/wav";
        }
        JSONObject ok = new JSONObject();
        ok.put("ok", true);
        ok.put("audioBase64", outBase64);
        ok.put("mimeType", outMime);
        ok.put("model", modelName);
        return ok;
    }

    private JSONObject extractAudioFromInteraction(JSONObject json) {
        JSONObject direct = json.optJSONObject("output_audio");
        if (direct != null && !direct.optString("data", "").isEmpty()) {
            return direct;
        }
        JSONArray steps = json.optJSONArray("steps");
        if (steps != null) {
            for (int i = 0; i < steps.length(); i++) {
                JSONObject step = steps.optJSONObject(i);
                if (step == null) continue;
                JSONArray content = step.optJSONArray("content");
                if (content == null) continue;
                for (int j = 0; j < content.length(); j++) {
                    JSONObject part = content.optJSONObject(j);
                    if (part != null && "audio".equals(part.optString("type"))
                            && !part.optString("data", "").isEmpty()) {
                        return part;
                    }
                }
            }
        }
        return null;
    }

    /**
     * Synchronous emotional TTS synthesis mirroring /api/tts in server.ts.
     * Supports raw REST steps[].content[] audio parsing, PCM->WAV wrapping, and
     * 4 separate Kore voice models so NEHA always speaks with her soft, sweet, natural voice.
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

            JSONObject voiceEntry = new JSONObject();
            voiceEntry.put("voice", "Kore");
            if (!language.isEmpty() && !"auto".equalsIgnoreCase(language)) {
                voiceEntry.put("language", language);
            }
            JSONArray speechConfig = new JSONArray();
            speechConfig.put(voiceEntry);

            JSONObject genConfig = new JSONObject();
            genConfig.put("speech_config", speechConfig);

            JSONObject responseFormat = new JSONObject();
            responseFormat.put("type", "audio");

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
                boolean isGenerateContent = "gemini-2.5-flash-preview-tts".equals(ttsModel);
                boolean isPromptInteractions = "gemini-3.1-flash-tts-preview".equals(ttsModel);

                Request request;
                if (isGenerateContent) {
                    JSONObject textPart = new JSONObject();
                    textPart.put("text", "Speak with " + style + ": " + text);
                    JSONArray parts = new JSONArray();
                    parts.put(textPart);
                    JSONObject content = new JSONObject();
                    content.put("parts", parts);
                    JSONArray contents = new JSONArray();
                    contents.put(content);

                    JSONObject prebuilt = new JSONObject();
                    prebuilt.put("voiceName", "Kore");
                    JSONObject vc = new JSONObject();
                    vc.put("prebuiltVoiceConfig", prebuilt);
                    JSONObject sc = new JSONObject();
                    sc.put("voiceConfig", vc);
                    JSONArray modalities = new JSONArray();
                    modalities.put("AUDIO");
                    JSONObject gc = new JSONObject();
                    gc.put("responseModalities", modalities);
                    gc.put("speechConfig", sc);

                    JSONObject payload = new JSONObject();
                    payload.put("contents", contents);
                    payload.put("generationConfig", gc);

                    request = new Request.Builder()
                            .url("https://generativelanguage.googleapis.com/v1beta/models/" + ttsModel + ":generateContent")
                            .addHeader("x-goog-api-key", trimmedKey)
                            .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                            .build();
                } else {
                    JSONObject payload = new JSONObject();
                    payload.put("model", ttsModel);
                    if (isPromptInteractions) {
                        payload.put("input", "Speak with " + style + ": " + text);
                    } else {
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
                        payload.put("input", inputArr);
                    }
                    payload.put("response_format", responseFormat);
                    payload.put("generation_config", genConfig);
                    payload.put("store", false);

                    request = new Request.Builder()
                            .url(INTERACTIONS_URL)
                            .addHeader("x-goog-api-key", trimmedKey)
                            .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                            .build();
                }

                try (Response response = ttsClient.newCall(request).execute()) {
                    String resBody = response.body() != null ? response.body().string() : "";
                    if (!response.isSuccessful()) {
                        int code = response.code();
                        String lower = resBody.toLowerCase(Locale.ROOT);
                        lastErr = mapErrorMessage(code, resBody);
                        if (code == 429 || lower.contains("rate limit") || lower.contains("resource_exhausted") || lower.contains("quota")) {
                            sawQuota = true;
                            long waitMs = (lower.contains("per day") || lower.contains("daily")) ? 5L * 60L * 1000L : 60L * 1000L;
                            ttsCooldownUntil.put(ttsModel, System.currentTimeMillis() + waitMs);
                            continue;
                        }
                        if (code == 400 || isRetryableStatus(code) || isRetryableBody(resBody)) {
                            ttsCooldownUntil.put(ttsModel, System.currentTimeMillis() + 30L * 1000L);
                            continue;
                        }
                        return makeErrorJson(lastErr);
                    }
                    JSONObject json = new JSONObject(resBody);
                    if (isGenerateContent) {
                        JSONArray cands = json.optJSONArray("candidates");
                        JSONObject cand0 = cands != null ? cands.optJSONObject(0) : null;
                        JSONObject cObj = cand0 != null ? cand0.optJSONObject("content") : null;
                        JSONArray parts = cObj != null ? cObj.optJSONArray("parts") : null;
                        if (parts != null) {
                            for (int i = 0; i < parts.length(); i++) {
                                JSONObject p = parts.optJSONObject(i);
                                JSONObject inline = p != null ? p.optJSONObject("inlineData") : null;
                                if (inline != null && !inline.optString("data", "").isEmpty()) {
                                    ttsCooldownUntil.remove(ttsModel);
                                    return buildOkAudioJson(
                                            inline.optString("data", ""),
                                            inline.optString("mimeType", "audio/L16;rate=24000"),
                                            24000,
                                            1,
                                            ttsModel
                                    ).toString();
                                }
                            }
                        }
                    } else {
                        JSONObject audioPart = extractAudioFromInteraction(json);
                        if (audioPart != null) {
                            String audioBase64 = audioPart.optString("data", "");
                            if (!audioBase64.isEmpty()) {
                                ttsCooldownUntil.remove(ttsModel);
                                return buildOkAudioJson(
                                        audioBase64,
                                        audioPart.optString("mime_type", "audio/wav"),
                                        audioPart.optInt("sample_rate", 24000),
                                        audioPart.optInt("channels", 1),
                                        ttsModel
                                ).toString();
                            }
                        }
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

    /**
     * Synchronous multimodal audio transcription mirroring /api/transcribe in server.ts.
     * Accurately transcribes Hindi, Hinglish, Assamese, Bengali, English, and mixed speech.
     */
    public String transcribeAudioSync(String apiKey, String requestJsonStr) {
        if (apiKey == null || apiKey.trim().isEmpty()) {
            return makeErrorJson("Gemini API key is not configured.");
        }
        String trimmedKey = apiKey.trim();
        try {
            JSONObject body = new JSONObject(requestJsonStr != null ? requestJsonStr : "{}");
            String audioBase64 = body.optString("audioBase64", "").trim();
            String rawMime = body.optString("mimeType", "audio/webm").trim().toLowerCase(Locale.ROOT);
            int semi = rawMime.indexOf(';');
            if (semi >= 0) rawMime = rawMime.substring(0, semi).trim();
            if ("audio/x-m4a".equals(rawMime) || "audio/m4a".equals(rawMime)) {
                rawMime = "audio/mp4";
            }
            String mimeType = rawMime.startsWith("audio/") ? rawMime : "audio/webm";
            String language = sanitize(body.optString("language", ""), 24);

            if (audioBase64.length() < 200) {
                return makeErrorJson("Audio clip is too short.");
            }
            if (audioBase64.length() > MAX_ATTACHMENT_BASE64_LEN) {
                return makeErrorJson("Audio clip is too large.");
            }

            String langHint = (!language.isEmpty() && !"auto".equalsIgnoreCase(language))
                    ? " Preferred language hint: " + language + " (still preserve the exact spoken words if the user speaks another language or mixes languages)."
                    : "";

            String prompt = "Transcribe ONLY the exact spoken words in this audio accurately. "
                    + "Preserve the original language (Hindi, Hinglish, Assamese, Bengali, English, or mixed). "
                    + "If the speaker speaks Hindi or Hinglish naturally, transcribe clearly in Hinglish or Devanagari without forcing it into wrong English words. "
                    + "If there is only silence, background noise, or unintelligible noise with no human speech, return an empty string."
                    + langHint
                    + " Return ONLY the transcript text with no quotes, labels, or explanation.";

            JSONObject audioPart = new JSONObject();
            audioPart.put("type", "audio");
            audioPart.put("mime_type", mimeType);
            audioPart.put("data", audioBase64);

            JSONObject textPart = new JSONObject();
            textPart.put("type", "text");
            textPart.put("text", prompt);

            JSONArray inputArr = new JSONArray();
            inputArr.put(audioPart);
            inputArr.put(textPart);

            JSONObject genConfig = new JSONObject();
            genConfig.put("thinking_level", "minimal");

            String[] transcribeModels = new String[]{"gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-helium"};
            for (String m : transcribeModels) {
                JSONObject payload = new JSONObject();
                payload.put("model", m);
                payload.put("input", inputArr);
                payload.put("generation_config", genConfig);
                payload.put("store", false);

                Request request = new Request.Builder()
                        .url(INTERACTIONS_URL)
                        .addHeader("x-goog-api-key", trimmedKey)
                        .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                        .build();

                try (Response response = ttsClient.newCall(request).execute()) {
                    if (!response.isSuccessful()) {
                        continue;
                    }
                    String resBody = response.body() != null ? response.body().string() : "";
                    String transcript = extractOutputText(new JSONObject(resBody));
                    JSONObject ok = new JSONObject();
                    ok.put("ok", true);
                    ok.put("transcript", transcript);
                    ok.put("model", m);
                    return ok.toString();
                } catch (IOException ignored) {
                    // try next model
                }
            }
            return makeErrorJson("Could not transcribe audio right now.");
        } catch (Exception ex) {
            return makeErrorJson("Failed to transcribe audio.");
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
        String verifiedSpeaker = sanitize(body.optString("speakerName", ""), 80);
        if (!verifiedSpeaker.isEmpty()) {
            sb.append("Verified speaker currently talking to you (by Voice ID): ").append(verifiedSpeaker).append("\n");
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

    public String getMediaStatusJson(String apiKey) {
        try {
            boolean configured = apiKey != null && !apiKey.trim().isEmpty();
            JSONObject obj = new JSONObject();
            obj.put("geminiConfigured", configured);
            obj.put("singleKeyMode", true);
            obj.put("promptEnhancer", configured ? "available_free_tier" : "unavailable");
            obj.put("editPresetAssistant", configured ? "available_free_tier" : "unavailable");
            obj.put("subtitleTranscriber", configured ? "available_free_tier" : "unavailable");
            obj.put("localImageEditor", "available_offline");
            obj.put("localPosterMaker", "available_offline");
            obj.put("localVideoEditor", "available_offline");
            obj.put("localSlideshowVideo", "available_offline");
            obj.put("cloudImageGeneration", configured ? "auto_if_paid_key" : "unavailable");
            obj.put("cloudVideoGeneration", configured ? "auto_if_paid_key" : "unavailable");
            obj.put("note", "Single Gemini API key powers everything automatically! Chat, Voice (Kore), Live Transcript, Prompt Enhancer, Smart Look, and offline Image/Video Editors work on the free key. Photorealistic AI Image Generation (gemini-3.1-flash-lite-image / gemini-nano-banana-3) and AI Video Generation (gemini-omni-1.2-flash) unlock automatically with the SAME key when billing/paid tier is enabled.");
            return obj.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    public String enhancePromptSync(String apiKey, String requestJsonStr) {
        if (apiKey == null || apiKey.trim().isEmpty()) {
            return makeErrorJson("Gemini API key is not saved yet. Open Settings -> General -> Enter / Save Gemini API Key.");
        }
        String trimmedKey = apiKey.trim();
        try {
            JSONObject body = new JSONObject(requestJsonStr != null ? requestJsonStr : "{}");
            String rawPrompt = sanitize(body.optString("prompt", ""), 1200);
            if (rawPrompt.isEmpty()) {
                return makeErrorJson("Please describe your image or video idea first.");
            }
            boolean isVideo = "video".equalsIgnoreCase(body.optString("mode", "image"));
            StringBuilder meta = new StringBuilder();
            appendCtx(meta, "Style", body.optString("style", ""));
            appendCtx(meta, "Aspect Ratio", body.optString("aspectRatio", ""));
            appendCtx(meta, "Lighting", body.optString("lighting", ""));
            appendCtx(meta, "Camera", body.optString("camera", ""));
            appendCtx(meta, "Background", body.optString("background", ""));

            String sys = isVideo
                    ? "You are an expert cinematic director and AI video prompt engineer. Given a short user idea (in Hindi, Hinglish, Assamese, Bengali, or English), produce a vivid, structured video prompt and concise 3-scene storyboard (Scene 1, Scene 2, Scene 3 with camera movement, lighting, and timing). Keep it clean and ready to paste into any video generator. Output plain text only."
                    : "You are an expert AI image prompt engineer. Expand the user idea (in Hindi, Hinglish, Assamese, Bengali, or English) into a single richly detailed, photorealistic/artistic English generation prompt specifying subject details, composition, style, lighting, lens/camera angle, color palette, mood, and background. Output ONLY the enhanced prompt text with no quotes or preamble.";

            String userInput = meta.length() > 0 ? rawPrompt + "\n\nControls:\n" + meta : rawPrompt;
            JSONObject genConfig = new JSONObject();
            genConfig.put("thinking_level", "minimal");

            String[] models = new String[]{"gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-helium"};
            for (String m : models) {
                JSONObject payload = new JSONObject();
                payload.put("model", m);
                payload.put("system_instruction", sys);
                payload.put("input", userInput);
                payload.put("generation_config", genConfig);
                payload.put("store", false);

                Request req = new Request.Builder()
                        .url(INTERACTIONS_URL)
                        .addHeader("x-goog-api-key", trimmedKey)
                        .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                        .build();

                try (Response res = client.newCall(req).execute()) {
                    if (!res.isSuccessful()) continue;
                    String resBody = res.body() != null ? res.body().string() : "";
                    String enhanced = extractOutputText(new JSONObject(resBody));
                    if (!enhanced.isEmpty()) {
                        JSONObject ok = new JSONObject();
                        ok.put("ok", true);
                        ok.put("enhancedPrompt", enhanced);
                        ok.put("model", m);
                        return ok.toString();
                    }
                } catch (IOException ignored) {
                    // try next model
                }
            }
            return makeErrorJson("Could not enhance prompt right now. Please try again.");
        } catch (Exception ex) {
            return makeErrorJson("Failed to enhance prompt.");
        }
    }

    public String suggestEditSync(String apiKey, String requestJsonStr) {
        if (apiKey == null || apiKey.trim().isEmpty()) {
            return makeErrorJson("Gemini API key is not saved yet. Open Settings -> General -> Enter / Save Gemini API Key.");
        }
        String trimmedKey = apiKey.trim();
        try {
            JSONObject body = new JSONObject(requestJsonStr != null ? requestJsonStr : "{}");
            String instruction = sanitize(body.optString("instruction", ""), 500);
            if (instruction.isEmpty()) {
                return makeErrorJson("Describe the edit you want first.");
            }
            String imageBase64 = body.optString("imageBase64", "").trim();
            String rawMime = body.optString("mimeType", "image/jpeg").trim().toLowerCase(Locale.ROOT);
            String mimeType = rawMime.startsWith("image/") ? rawMime.split(";")[0].trim() : "image/jpeg";

            JSONArray inputParts = new JSONArray();
            if (!imageBase64.isEmpty() && imageBase64.length() < MAX_ATTACHMENT_BASE64_LEN) {
                JSONObject img = new JSONObject();
                img.put("type", "image");
                img.put("mime_type", mimeType);
                img.put("data", imageBase64);
                inputParts.put(img);
            }
            JSONObject txt = new JSONObject();
            txt.put("type", "text");
            txt.put("text", "The user wants to edit a photo with instruction: \"" + instruction + "\". "
                    + "Return ONLY a strict JSON object with numeric adjustment values matching the instruction: "
                    + "{\"brightness\":50..180,\"contrast\":50..180,\"saturation\":0..220,\"blur\":0..8,\"filter\":\"none|cinematic|vintage|bw|vivid|sunset|neon\",\"summary\":\"short Hinglish/English explanation of adjustments applied\"}. "
                    + "Default neutral values are brightness:100, contrast:100, saturation:100, blur:0, filter:\"none\". "
                    + "No markdown, no backticks, JSON only.");
            inputParts.put(txt);

            JSONObject genConfig = new JSONObject();
            genConfig.put("thinking_level", "minimal");

            String[] models = new String[]{"gemini-3.5-flash-lite", "gemini-helium"};
            for (String m : models) {
                JSONObject payload = new JSONObject();
                payload.put("model", m);
                payload.put("input", inputParts);
                payload.put("generation_config", genConfig);
                payload.put("store", false);

                Request req = new Request.Builder()
                        .url(INTERACTIONS_URL)
                        .addHeader("x-goog-api-key", trimmedKey)
                        .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                        .build();

                try (Response res = client.newCall(req).execute()) {
                    if (!res.isSuccessful()) continue;
                    String resBody = res.body() != null ? res.body().string() : "";
                    String rawText = extractOutputText(new JSONObject(resBody));
                    int s = rawText.indexOf('{');
                    int e = rawText.lastIndexOf('}');
                    if (s >= 0 && e > s) {
                        JSONObject parsed = new JSONObject(rawText.substring(s, e + 1));
                        String filter = parsed.optString("filter", "none");
                        if (!filter.matches("none|cinematic|vintage|bw|vivid|sunset|neon")) {
                            filter = "none";
                        }
                        JSONObject ok = new JSONObject();
                        ok.put("ok", true);
                        ok.put("brightness", clampInt(parsed.optDouble("brightness", 100), 50, 180));
                        ok.put("contrast", clampInt(parsed.optDouble("contrast", 100), 50, 180));
                        ok.put("saturation", clampInt(parsed.optDouble("saturation", 100), 0, 220));
                        ok.put("blur", clampInt(parsed.optDouble("blur", 0), 0, 8));
                        ok.put("filter", filter);
                        ok.put("summary", sanitize(parsed.optString("summary", "Applied smart look preset."), 200));
                        return ok.toString();
                    }
                } catch (Exception ignored) {
                    // try next model
                }
            }
            return makeErrorJson("Could not compute edit suggestions right now.");
        } catch (Exception ex) {
            return makeErrorJson("Failed to suggest edit preset.");
        }
    }

    public String generateImageSync(String apiKey, String requestJsonStr) {
        if (apiKey == null || apiKey.trim().isEmpty()) {
            return makeErrorJson("No Gemini API key saved. Save your single GEMINI_API_KEY in Settings -> General.");
        }
        String trimmedKey = apiKey.trim();
        try {
            JSONObject body = new JSONObject(requestJsonStr != null ? requestJsonStr : "{}");
            String prompt = sanitize(body.optString("prompt", ""), 1500);
            if (prompt.isEmpty()) {
                return makeErrorJson("Please enter an image prompt first.");
            }
            String ratio = body.optString("aspectRatio", "1:1");
            if (!ratio.matches("1:1|9:16|16:9|4:3|3:4|3:2|2:3")) ratio = "1:1";
            String style = sanitize(body.optString("style", ""), 80);
            String fullPrompt = style.isEmpty() ? prompt : (prompt + ", " + style + " style");

            String srcB64 = body.optString("sourceImageBase64", "").trim();
            String srcMime = body.optString("sourceMimeType", "image/jpeg").trim().toLowerCase(Locale.ROOT);
            Object inputObj;
            if (!srcB64.isEmpty() && srcB64.length() < MAX_ATTACHMENT_BASE64_LEN) {
                JSONArray arr = new JSONArray();
                JSONObject img = new JSONObject();
                img.put("type", "image");
                img.put("mime_type", srcMime.startsWith("image/") ? srcMime.split(";")[0].trim() : "image/jpeg");
                img.put("data", srcB64);
                arr.put(img);
                JSONObject txt = new JSONObject();
                txt.put("type", "text");
                txt.put("text", fullPrompt);
                arr.put(txt);
                inputObj = arr;
            } else {
                inputObj = fullPrompt;
            }

            boolean highQuality = body.optBoolean("highQuality", false);
            String[] models = highQuality
                    ? new String[]{"gemini-nano-banana-3", "gemini-3.1-flash-lite-image"}
                    : new String[]{"gemini-3.1-flash-lite-image", "gemini-nano-banana-3"};

            boolean sawPaidLimit = false;
            String lastErr = "Could not generate AI image with the current API key.";

            for (String m : models) {
                JSONObject rf = new JSONObject();
                rf.put("type", "image");
                rf.put("aspect_ratio", ratio);
                if ("gemini-nano-banana-3".equals(m)) rf.put("image_size", "1K");

                JSONObject payload = new JSONObject();
                payload.put("model", m);
                payload.put("input", inputObj);
                payload.put("response_format", rf);
                payload.put("store", false);

                Request req = new Request.Builder()
                        .url(INTERACTIONS_URL)
                        .addHeader("x-goog-api-key", trimmedKey)
                        .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                        .build();

                try (Response res = mediaClient.newCall(req).execute()) {
                    String resBody = res.body() != null ? res.body().string() : "";
                    if (!res.isSuccessful()) {
                        int code = res.code();
                        String lower = resBody.toLowerCase(Locale.ROOT);
                        if (code == 402 || code == 403 || code == 429
                                || lower.contains("billing") || lower.contains("paid")
                                || lower.contains("quota") || lower.contains("resource_exhausted")
                                || lower.contains("not available") || lower.contains("permission_denied")) {
                            sawPaidLimit = true;
                            lastErr = "Your current single Gemini API key is on the free tier. Enable billing on the SAME key to unlock photorealistic AI image generation — no second key needed!";
                        } else {
                            lastErr = mapErrorMessage(code, resBody);
                        }
                        continue;
                    }
                    JSONObject json = new JSONObject(resBody);
                    JSONObject imgPart = extractMediaFromInteraction(json, "output_image", "image");
                    if (imgPart != null) {
                        JSONObject ok = new JSONObject();
                        ok.put("ok", true);
                        ok.put("imageBase64", imgPart.optString("data", ""));
                        ok.put("mimeType", imgPart.optString("mime_type", "image/png"));
                        ok.put("model", m);
                        return ok.toString();
                    }
                } catch (IOException ioEx) {
                    lastErr = "AI image generation timed out or network failed.";
                }
            }
            JSONObject fail = new JSONObject();
            fail.put("ok", false);
            fail.put("paidRequired", sawPaidLimit);
            fail.put("error", lastErr);
            return fail.toString();
        } catch (Exception ex) {
            return makeErrorJson("Failed to generate AI image.");
        }
    }

    public String generateVideoSync(String apiKey, String requestJsonStr) {
        if (apiKey == null || apiKey.trim().isEmpty()) {
            return makeErrorJson("No Gemini API key saved. Save your single GEMINI_API_KEY in Settings -> General.");
        }
        String trimmedKey = apiKey.trim();
        try {
            JSONObject body = new JSONObject(requestJsonStr != null ? requestJsonStr : "{}");
            String prompt = sanitize(body.optString("prompt", ""), 1200);
            if (prompt.isEmpty()) {
                return makeErrorJson("Please enter a video prompt first.");
            }
            String ratio = "9:16".equals(body.optString("aspectRatio", "16:9")) ? "9:16" : "16:9";
            String style = sanitize(body.optString("style", ""), 80);
            String fullPrompt = style.isEmpty() ? prompt : (prompt + ", " + style + " style");

            String srcB64 = body.optString("sourceImageBase64", "").trim();
            String srcMime = body.optString("sourceMimeType", "image/jpeg").trim().toLowerCase(Locale.ROOT);
            Object inputObj;
            if (!srcB64.isEmpty() && srcB64.length() < MAX_ATTACHMENT_BASE64_LEN) {
                JSONArray arr = new JSONArray();
                JSONObject img = new JSONObject();
                img.put("type", "image");
                img.put("mime_type", srcMime.startsWith("image/") ? srcMime.split(";")[0].trim() : "image/jpeg");
                img.put("data", srcB64);
                arr.put(img);
                JSONObject txt = new JSONObject();
                txt.put("type", "text");
                txt.put("text", fullPrompt);
                arr.put(txt);
                inputObj = arr;
            } else {
                inputObj = fullPrompt;
            }

            JSONObject rf = new JSONObject();
            rf.put("type", "video");
            rf.put("aspect_ratio", ratio);

            JSONObject payload = new JSONObject();
            payload.put("model", "gemini-omni-1.2-flash");
            payload.put("input", inputObj);
            payload.put("response_format", rf);
            payload.put("store", false);

            Request req = new Request.Builder()
                    .url(INTERACTIONS_URL)
                    .addHeader("x-goog-api-key", trimmedKey)
                    .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                    .build();

            try (Response res = mediaClient.newCall(req).execute()) {
                String resBody = res.body() != null ? res.body().string() : "";
                if (!res.isSuccessful()) {
                    int code = res.code();
                    String lower = resBody.toLowerCase(Locale.ROOT);
                    boolean paidRequired = code == 402 || code == 403 || code == 429
                            || lower.contains("billing") || lower.contains("paid")
                            || lower.contains("quota") || lower.contains("resource_exhausted")
                            || lower.contains("not available") || lower.contains("permission_denied");
                    JSONObject fail = new JSONObject();
                    fail.put("ok", false);
                    fail.put("paidRequired", paidRequired);
                    fail.put("error", paidRequired
                            ? "Your current single Gemini API key is on the free tier. Enable billing on the SAME key to unlock AI text-to-video generation — no second key needed!"
                            : mapErrorMessage(code, resBody));
                    return fail.toString();
                }
                JSONObject json = new JSONObject(resBody);
                JSONObject vidPart = extractMediaFromInteraction(json, "output_video", "video");
                if (vidPart != null) {
                    JSONObject ok = new JSONObject();
                    ok.put("ok", true);
                    ok.put("videoBase64", vidPart.optString("data", ""));
                    ok.put("mimeType", vidPart.optString("mime_type", "video/mp4"));
                    ok.put("model", "gemini-omni-1.2-flash");
                    return ok.toString();
                }
                return makeErrorJson("No video bytes returned. Try Photo-to-Video Creator offline.");
            }
        } catch (IOException ioEx) {
            return makeErrorJson("AI video generation timed out or network failed.");
        } catch (Exception ex) {
            return makeErrorJson("Failed to generate AI video.");
        }
    }

    private JSONObject extractMediaFromInteraction(JSONObject json, String directKey, String blockType) {
        JSONObject direct = json.optJSONObject(directKey);
        if (direct != null && !direct.optString("data", "").isEmpty()) {
            return direct;
        }
        JSONArray steps = json.optJSONArray("steps");
        if (steps != null) {
            for (int i = 0; i < steps.length(); i++) {
                JSONObject step = steps.optJSONObject(i);
                if (step == null) continue;
                JSONArray content = step.optJSONArray("content");
                if (content == null) continue;
                for (int j = 0; j < content.length(); j++) {
                    JSONObject part = content.optJSONObject(j);
                    if (part != null && blockType.equals(part.optString("type"))
                            && !part.optString("data", "").isEmpty()) {
                        return part;
                    }
                }
            }
        }
        return null;
    }

    private int clampInt(double value, int min, int max) {
        if (Double.isNaN(value) || Double.isInfinite(value)) return min;
        return Math.max(min, Math.min(max, (int) Math.round(value)));
    }

    public String sendDirectChatSync(String apiKey, String requestJsonStr) {
        if (apiKey == null || apiKey.trim().isEmpty()) {
            return makeErrorJson("Gemini API key is not saved yet. Open Settings -> Gemini AI.");
        }
        String trimmedKey = apiKey.trim();
        try {
            JSONObject body = new JSONObject(requestJsonStr != null ? requestJsonStr : "{}");
            String message = sanitize(body.optString("message", ""), 12000);
            String language = sanitize(body.optString("language", "auto"), 32);
            String systemHint = sanitize(body.optString("systemHint", ""), 300);
            JSONArray history = body.optJSONArray("history");
            JSONObject attachment = body.optJSONObject("attachment");

            StringBuilder histSb = new StringBuilder();
            if (history != null) {
                int start = Math.max(0, history.length() - 14);
                for (int i = start; i < history.length(); i++) {
                    JSONObject h = history.optJSONObject(i);
                    if (h == null) continue;
                    String role = "user".equals(h.optString("role")) ? "User" : "NEHA";
                    String txt = sanitize(h.optString("text", ""), 2500);
                    if (!txt.isEmpty()) histSb.append(role).append(": ").append(txt).append("\n");
                }
            }

            String langNote = !"auto".equalsIgnoreCase(language) && !language.isEmpty()
                    ? "Respond naturally in " + language + " unless asked otherwise."
                    : "Reply in the exact same language/script as the user message (Hindi, Hinglish, English, Assamese, Bengali, etc.).";

            String sysPrompt = "You are NEHA AI in dedicated Chat mode — a helpful, accurate ChatGPT-style assistant. "
                    + "Give clear structured Markdown and runnable fenced code blocks when writing code. "
                    + "Do NOT output [[NEHA_ACTION:...]] or [[NEHA_TONE:...]] tags. " + langNote
                    + (!systemHint.isEmpty() ? "\nExtra instruction: " + systemHint : "");

            JSONArray inputParts = new JSONArray();
            JSONObject textPart = new JSONObject();
            textPart.put("type", "text");
            textPart.put("text", (histSb.length() > 0 ? "Conversation history:\n" + histSb + "\n" : "")
                    + "User: " + (!message.isEmpty() ? message : "Please analyze the attached file."));
            inputParts.put(textPart);

            if (attachment != null) {
                String mime = sanitize(attachment.optString("mimeType", ""), 100).toLowerCase(Locale.ROOT);
                String textContent = attachment.optString("textContent", "");
                String base64Data = attachment.optString("base64Data", "");
                if (!textContent.trim().isEmpty()) {
                    JSONObject docPart = new JSONObject();
                    docPart.put("type", "text");
                    docPart.put("text", "\nAttached file (" + sanitize(attachment.optString("name", "file"), 120) + "):\n"
                            + textContent.substring(0, Math.min(textContent.length(), 18000)));
                    inputParts.put(docPart);
                } else if (!base64Data.isEmpty() && base64Data.length() <= MAX_ATTACHMENT_BASE64_LEN && isAllowedMime(mime)) {
                    JSONObject mediaPart = new JSONObject();
                    String typeKey = mime.startsWith("image/") ? "image"
                            : mime.startsWith("audio/") ? "audio"
                            : mime.startsWith("video/") ? "video" : "document";
                    mediaPart.put("type", typeKey);
                    mediaPart.put("mime_type", mime);
                    mediaPart.put("data", base64Data);
                    inputParts.put(mediaPart);
                }
            }

            JSONObject payload = new JSONObject();
            payload.put("model", DEFAULT_MODEL);
            payload.put("system_instruction", sysPrompt);
            payload.put("input", inputParts);
            JSONObject gen = new JSONObject();
            gen.put("thinking_level", "minimal");
            gen.put("max_output_tokens", 2048);
            payload.put("generation_config", gen);
            payload.put("store", false);

            Request req = new Request.Builder()
                    .url(INTERACTIONS_ENDPOINT)
                    .header("Content-Type", "application/json")
                    .header("x-goog-api-key", trimmedKey)
                    .header("User-Agent", "aistudio-build")
                    .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                    .build();
            try (Response resp = client.newCall(req).execute()) {
                String respBody = resp.body() != null ? resp.body().string() : "";
                if (!resp.isSuccessful()) {
                    return makeErrorJson(mapErrorMessage(resp.code(), respBody));
                }
                String outText = extractOutputText(new JSONObject(respBody));
                JSONObject res = new JSONObject();
                res.put("ok", true);
                res.put("fullText", outText);
                res.put("model", DEFAULT_MODEL);
                return res.toString();
            }
        } catch (Exception e) {
            return makeErrorJson("Could not reach Gemini. Check internet or API key.");
        }
    }

    public String generateTopicOutlineSync(String apiKey, String requestJsonStr) {
        if (apiKey == null || apiKey.trim().isEmpty()) {
            return makeErrorJson("Gemini API key is not saved yet. Open Settings -> Gemini AI.");
        }
        String trimmedKey = apiKey.trim();
        try {
            JSONObject body = new JSONObject(requestJsonStr != null ? requestJsonStr : "{}");
            String topic = sanitize(body.optString("topic", ""), 300);
            String language = sanitize(body.optString("language", "hi-IN"), 40);
            String level = sanitize(body.optString("level", "Beginner"), 30);
            if (topic.isEmpty()) return makeErrorJson("Please enter a topic first.");

            String langLabel = "hi-IN".equals(language)
                    ? "natural Hinglish/Hindi (clear, easy to speak & read)"
                    : "as-IN".equals(language) ? "simple Assamese (অসমীয়া) with clear key terms"
                    : "bn-IN".equals(language) ? "simple Bengali (বাংলা)"
                    : "clear natural English";

            String prompt = "Create a structured educational video lesson plan for the topic: \"" + topic + "\".\n"
                    + "Target level: " + level + ".\nLanguage: " + langLabel + ".\n"
                    + "Return STRICT valid JSON only (no markdown fences) matching:\n"
                    + "{\"overview\":\"2-sentence overview\",\"scenes\":[{\"title\":\"Short title\",\"narration\":\"40-75 words warm NEHA teacher narration\",\"durationSec\":14,\"diagramType\":\"concept_map|flow_steps|comparison|cycle|formula_card|timeline|chart_bars\",\"nodes\":[\"4-5 visual labels\"],\"highlightWords\":[\"2-4 words\"],\"caption\":\"Crisp caption\",\"checkpointQuestion\":\"Optional check-in on scene 2 and 4\"}],\"summary\":\"Summary\",\"keyPoints\":[\"4-6 points\"],\"definitions\":[{\"term\":\"Term\",\"meaning\":\"Meaning\"}],\"practicalExamples\":[\"2-3 examples\"],\"quiz\":[{\"question\":\"MCQ\",\"options\":[\"A\",\"B\",\"C\",\"D\"],\"correctIndex\":0,\"explanation\":\"Why\"}],\"followUpTopics\":[\"3 topics\"]}\n"
                    + "Produce exactly 5 scenes and 3 quiz questions. Use accurate facts only.";

            JSONObject payload = new JSONObject();
            payload.put("model", DEFAULT_MODEL);
            payload.put("input", prompt);
            JSONObject gen = new JSONObject();
            gen.put("thinking_level", "minimal");
            gen.put("max_output_tokens", 2800);
            payload.put("generation_config", gen);
            payload.put("store", false);

            Request req = new Request.Builder()
                    .url(INTERACTIONS_ENDPOINT)
                    .header("Content-Type", "application/json")
                    .header("x-goog-api-key", trimmedKey)
                    .header("User-Agent", "aistudio-build")
                    .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                    .build();
            try (Response resp = client.newCall(req).execute()) {
                String respBody = resp.body() != null ? resp.body().string() : "";
                if (!resp.isSuccessful()) return makeErrorJson(mapErrorMessage(resp.code(), respBody));
                String raw = extractOutputText(new JSONObject(respBody));
                int start = raw.indexOf('{');
                int end = raw.lastIndexOf('}');
                if (start < 0 || end <= start) {
                    return makeErrorJson("Could not parse lesson outline. Please try again.");
                }
                JSONObject outline = new JSONObject(raw.substring(start, end + 1));
                JSONObject res = new JSONObject();
                res.put("ok", true);
                res.put("outline", outline);
                res.put("model", DEFAULT_MODEL);
                return res.toString();
            }
        } catch (Exception e) {
            return makeErrorJson("Could not generate topic outline. Check internet.");
        }
    }

    public String answerTopicDoubtSync(String apiKey, String requestJsonStr) {
        if (apiKey == null || apiKey.trim().isEmpty()) {
            return makeErrorJson("Gemini API key is not saved yet. Open Settings -> Gemini AI.");
        }
        String trimmedKey = apiKey.trim();
        try {
            JSONObject body = new JSONObject(requestJsonStr != null ? requestJsonStr : "{}");
            String question = sanitize(body.optString("question", ""), 1500);
            if (question.isEmpty()) return makeErrorJson("Please enter your doubt first.");
            String topic = sanitize(body.optString("topic", ""), 160);
            String level = sanitize(body.optString("level", "Beginner"), 30);
            String language = sanitize(body.optString("language", ""), 30);
            String sceneTitle = sanitize(body.optString("sceneTitle", ""), 120);
            String sceneNarration = sanitize(body.optString("sceneNarration", ""), 600);

            String sysPrompt = "You are NEHA, a warm patient AI teacher pausing a lesson on \"" + topic
                    + "\" (Level: " + level + "). Current scene: \"" + sceneTitle
                    + "\". Scene narration: \"" + sceneNarration
                    + "\". Answer the doubt in SIMPLER, fresh words with an everyday analogy — do NOT just repeat the narration. "
                    + "Language hint: " + (!language.isEmpty() ? language : "match student question")
                    + ". Keep concise (3-6 sentences) and ask if the doubt is cleared.";

            JSONObject payload = new JSONObject();
            payload.put("model", DEFAULT_MODEL);
            payload.put("system_instruction", sysPrompt);
            payload.put("input", "Student doubt: " + question);
            JSONObject gen = new JSONObject();
            gen.put("thinking_level", "minimal");
            gen.put("max_output_tokens", 700);
            payload.put("generation_config", gen);
            payload.put("store", false);

            Request req = new Request.Builder()
                    .url(INTERACTIONS_ENDPOINT)
                    .header("Content-Type", "application/json")
                    .header("x-goog-api-key", trimmedKey)
                    .header("User-Agent", "aistudio-build")
                    .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                    .build();
            try (Response resp = client.newCall(req).execute()) {
                String respBody = resp.body() != null ? resp.body().string() : "";
                if (!resp.isSuccessful()) return makeErrorJson(mapErrorMessage(resp.code(), respBody));
                JSONObject res = new JSONObject();
                res.put("ok", true);
                res.put("answer", extractOutputText(new JSONObject(respBody)));
                res.put("model", DEFAULT_MODEL);
                return res.toString();
            }
        } catch (Exception e) {
            return makeErrorJson("Could not answer doubt right now.");
        }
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
