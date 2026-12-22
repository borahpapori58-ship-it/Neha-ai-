package com.neha.ai.ai;

import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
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

    private static final String[] MODELS = new String[]{"gemini-3.5-flash-lite", "gemini-helium"};
    private static final MediaType JSON_MEDIA = MediaType.get("application/json; charset=utf-8");

    private final OkHttpClient client;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    public GeminiClient() {
        this.client = new OkHttpClient.Builder()
                .connectTimeout(20, TimeUnit.SECONDS)
                .readTimeout(60, TimeUnit.SECONDS)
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
            String url = "https://generativelanguage.googleapis.com/v1beta/interactions";
            JSONObject payload = new JSONObject();
            payload.put("model", MODELS[modelIndex]);
            payload.put("input", prompt);
            payload.put("system_instruction",
                    "You are NEHA, a warm, intelligent, multilingual female AI companion and Android assistant. Match the user's language and emotion naturally.");
            payload.put("store", false);

            Request request = new Request.Builder()
                    .url(url)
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
                    String bodyStr = response.body() != null ? response.body().string() : "";
                    if (!response.isSuccessful()) {
                        int code = response.code();
                        if ((code == 429 || code == 503 || code == 404) && modelIndex + 1 < MODELS.length) {
                            sendWithModel(apiKey, prompt, modelIndex + 1, callback);
                            return;
                        }
                        String msg = code == 400 || code == 403
                                ? "Invalid Gemini API key or permission denied."
                                : code == 429
                                ? "Gemini quota limit reached. Try again shortly."
                                : "Gemini request failed (" + code + ").";
                        mainHandler.post(() -> callback.onError(msg));
                        return;
                    }
                    try {
                        JSONObject json = new JSONObject(bodyStr);
                        String text = json.optString("output_text", "");
                        if (text.isEmpty() && json.has("steps")) {
                            JSONArray steps = json.getJSONArray("steps");
                            StringBuilder sb = new StringBuilder();
                            for (int i = 0; i < steps.length(); i++) {
                                JSONObject step = steps.getJSONObject(i);
                                if ("model_output".equals(step.optString("type"))) {
                                    JSONArray content = step.optJSONArray("content");
                                    if (content != null) {
                                        for (int j = 0; j < content.length(); j++) {
                                            JSONObject part = content.getJSONObject(j);
                                            if ("text".equals(part.optString("type"))) {
                                                sb.append(part.optString("text"));
                                            }
                                        }
                                    }
                                }
                            }
                            text = sb.toString();
                        }
                        final String finalText = text.trim();
                        mainHandler.post(() -> callback.onSuccess(finalText));
                    } catch (Exception ex) {
                        mainHandler.post(() -> callback.onError("Could not parse Gemini response."));
                    }
                }
            });
        } catch (Exception e) {
            mainHandler.post(() -> callback.onError("Failed to prepare Gemini request."));
        }
    }
}
