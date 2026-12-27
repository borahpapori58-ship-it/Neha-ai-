package com.neha.ai.ui;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Base64;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewAssetLoader;

import com.neha.ai.ai.GeminiClient;
import com.neha.ai.chat.ChatDatabaseHelper;
import com.neha.ai.local.LocalModelManager;
import com.neha.ai.security.KeystoreHelper;
import com.neha.ai.services.NehaAccessibilityService;
import com.neha.ai.services.VoiceGuardianService;
import com.neha.ai.system.AppLauncherHelper;
import com.neha.ai.system.DeviceHealthHelper;
import com.neha.ai.system.MediaStudioHelper;
import com.neha.ai.topic.TopicLessonHelper;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Hosts the exact production Google AI Studio preview UI (bundled in assets/www/)
 * via WebViewAssetLoader on https://appassets.androidplatform.net/, wired directly
 * to native Android Keystore, Gemini API, MediaPlayer WAV playback, native TextToSpeech,
 * Torch, App Launcher, Play Store, Uninstall, Device Health, AccessibilityService,
 * and VoiceGuardianService through the NehaNative bridge.
 */
public class MainActivity extends AppCompatActivity {

    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + ASSET_HOST + "/index.html";
    private static final int MIDNIGHT_BG = Color.parseColor("#050614");

    private WebView webView;
    private WebViewAssetLoader assetLoader;
    private final GeminiClient geminiClient = new GeminiClient();
    private LocalModelManager localModelManager;
    private ChatDatabaseHelper chatDb;
    private TopicLessonHelper topicDb;
    private final ExecutorService executor = Executors.newCachedThreadPool();

    private MediaPlayer activeMediaPlayer;
    private File activeTempAudioFile;
    private AudioManager audioManager;
    private AudioFocusRequest activeAudioFocusRequest;
    private TextToSpeech nativeTts;
    private volatile boolean nativeTtsReady = false;
    private volatile String activeTtsRequestId = null;
    private volatile String activeMediaRequestId = null;

    private ValueCallback<Uri[]> filePathCallback;
    private PermissionRequest pendingWebPermissionRequest;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private String pendingGeoOrigin;

    private final ActivityResultLauncher<Intent> fileChooserLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (filePathCallback == null) return;
                Uri[] uris = null;
                if (result.getResultCode() == RESULT_OK && result.getData() != null) {
                    Intent data = result.getData();
                    ClipData clip = data.getClipData();
                    if (clip != null && clip.getItemCount() > 0) {
                        uris = new Uri[clip.getItemCount()];
                        for (int i = 0; i < clip.getItemCount(); i++) {
                            uris[i] = clip.getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        uris = new Uri[]{data.getData()};
                    }
                }
                filePathCallback.onReceiveValue(uris);
                filePathCallback = null;
            });

    private final ActivityResultLauncher<String[]> mediaPermissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(), this::handleMediaPermissionsResult);

    private final ActivityResultLauncher<String[]> geoPermissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(), result -> {
                if (pendingGeoCallback != null && pendingGeoOrigin != null) {
                    boolean granted = Boolean.TRUE.equals(result.get(Manifest.permission.ACCESS_FINE_LOCATION))
                            || Boolean.TRUE.equals(result.get(Manifest.permission.ACCESS_COARSE_LOCATION));
                    pendingGeoCallback.invoke(pendingGeoOrigin, granted, false);
                }
                pendingGeoCallback = null;
                pendingGeoOrigin = null;
            });

    private final ActivityResultLauncher<String[]> guardianPermissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(), result -> {
                boolean hasMic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                        == PackageManager.PERMISSION_GRANTED;
                if (hasMic) {
                    launchVoiceGuardianService();
                }
            });

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        localModelManager = new LocalModelManager(this);
        chatDb = new ChatDatabaseHelper(this);
        topicDb = new TopicLessonHelper(this);
        initNativeTts();

        Window window = getWindow();
        window.setStatusBarColor(MIDNIGHT_BG);
        window.setNavigationBarColor(MIDNIGHT_BG);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(MIDNIGHT_BG);
        root.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        webView = new WebView(this);
        webView.setBackgroundColor(MIDNIGHT_BG);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        root.addView(webView);
        setContentView(root);

        assetLoader = new WebViewAssetLoader.Builder()
                .setDomain(ASSET_HOST)
                .addPathHandler("/", this::handleAssetRequest)
                .build();

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setGeolocationEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setTextZoom(100);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new NehaNativeBridge(), "NehaNative");

        webView.setWebViewClient(new WebViewClient() {
            @Nullable
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String host = uri.getHost();
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
                if (ASSET_HOST.equalsIgnoreCase(host) && ("https".equals(scheme) || "http".equals(scheme))) {
                    return false;
                }
                openExternalUri(uri);
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> handleWebPermissionRequest(request));
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                runOnUiThread(() -> {
                    boolean hasFine = ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_FINE_LOCATION)
                            == PackageManager.PERMISSION_GRANTED;
                    boolean hasCoarse = ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_COARSE_LOCATION)
                            == PackageManager.PERMISSION_GRANTED;
                    if (hasFine || hasCoarse) {
                        callback.invoke(origin, true, false);
                    } else {
                        pendingGeoCallback = callback;
                        pendingGeoOrigin = origin;
                        geoPermissionLauncher.launch(new String[]{
                                Manifest.permission.ACCESS_FINE_LOCATION,
                                Manifest.permission.ACCESS_COARSE_LOCATION
                        });
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> filePathCb,
                    FileChooserParams fileChooserParams
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = filePathCb;
                try {
                    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    String[] acceptTypes = fileChooserParams != null ? fileChooserParams.getAcceptTypes() : null;
                    if (acceptTypes != null && acceptTypes.length > 0) {
                        java.util.List<String> validMimes = new java.util.ArrayList<>();
                        boolean allowAny = false;
                        for (String raw : acceptTypes) {
                            if (raw == null) continue;
                            String t = raw.trim();
                            if (t.isEmpty() || "*/*".equals(t) || t.startsWith(".")) {
                                allowAny = true;
                                break;
                            }
                            if (t.contains("/")) {
                                validMimes.add(t);
                            }
                        }
                        if (!allowAny && !validMimes.isEmpty()) {
                            intent.putExtra(Intent.EXTRA_MIME_TYPES, validMimes.toArray(new String[0]));
                        }
                    }
                    boolean allowMultiple = fileChooserParams != null
                            && fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, allowMultiple);
                    fileChooserLauncher.launch(Intent.createChooser(intent, "Choose file for NEHA"));
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView == null) {
                    finish();
                    return;
                }
                webView.evaluateJavascript(
                        "(function(){return window.__nehaNativeBackPressed ? !!window.__nehaNativeBackPressed() : false;})()",
                        value -> {
                            if (!"true".equals(value)) {
                                if (webView != null && webView.canGoBack()) {
                                    webView.goBack();
                                } else {
                                    finish();
                                }
                            }
                        }
                );
            }
        });

        webView.loadUrl(START_URL);
    }

    private void initNativeTts() {
        try {
            nativeTts = new TextToSpeech(this, status -> {
                nativeTtsReady = (status == TextToSpeech.SUCCESS);
                if (nativeTtsReady && nativeTts != null) {
                    nativeTts.setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build());
                    nativeTts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override
                        public void onStart(String utteranceId) {
                            if (utteranceId != null && utteranceId.equals(activeTtsRequestId)) {
                                notifyAudioStarted(utteranceId);
                            }
                        }

                        @Override
                        public void onDone(String utteranceId) {
                            if (utteranceId != null && utteranceId.equals(activeTtsRequestId)) {
                                activeTtsRequestId = null;
                                abandonAudioFocus();
                                resolveBridgeCall(utteranceId, "{\"ok\":true}");
                            }
                        }

                        @Override
                        public void onError(String utteranceId) {
                            if (utteranceId != null && utteranceId.equals(activeTtsRequestId)) {
                                activeTtsRequestId = null;
                                abandonAudioFocus();
                                resolveBridgeCall(utteranceId, "{\"ok\":false,\"error\":\"TTS playback error\"}");
                            }
                        }
                    });
                }
            });
        } catch (Exception ignored) {
            nativeTtsReady = false;
        }
    }

    private void requestAudioFocus() {
        if (audioManager == null) return;
        try {
            AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (activeAudioFocusRequest == null) {
                    activeAudioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                            .setAudioAttributes(attrs)
                            .setAcceptsDelayedFocusGain(false)
                            .setOnAudioFocusChangeListener(focusChange -> {
                            })
                            .build();
                }
                audioManager.requestAudioFocus(activeAudioFocusRequest);
            }
        } catch (Exception ignored) {
        }
    }

    private void abandonAudioFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && activeAudioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(activeAudioFocusRequest);
            }
        } catch (Exception ignored) {
        }
    }

    private void stopNativeAudioInternal() {
        if (activeMediaPlayer != null) {
            try {
                if (activeMediaPlayer.isPlaying()) {
                    activeMediaPlayer.stop();
                }
            } catch (Exception ignored) {
            }
            try {
                activeMediaPlayer.release();
            } catch (Exception ignored) {
            }
            activeMediaPlayer = null;
        }
        if (activeTempAudioFile != null) {
            try {
                activeTempAudioFile.delete();
            } catch (Exception ignored) {
            }
            activeTempAudioFile = null;
        }
        if (activeMediaRequestId != null) {
            String prevMedia = activeMediaRequestId;
            activeMediaRequestId = null;
            resolveBridgeCall(prevMedia, "{\"ok\":true}");
        }
        if (nativeTts != null) {
            try {
                nativeTts.stop();
            } catch (Exception ignored) {
            }
        }
        if (activeTtsRequestId != null) {
            String prev = activeTtsRequestId;
            activeTtsRequestId = null;
            resolveBridgeCall(prev, "{\"ok\":true}");
        }
        abandonAudioFocus();
    }

    private void playAudioBase64Internal(String requestId, String base64Data, String mimeType, float speed) {
        final AtomicBoolean resolved = new AtomicBoolean(false);
        Runnable finishError = () -> {
            if (resolved.compareAndSet(false, true)) {
                abandonAudioFocus();
                resolveBridgeCall(requestId, "{\"ok\":false,\"error\":\"Native audio playback failed\"}");
            }
        };
        Runnable finishOk = () -> {
            if (resolved.compareAndSet(false, true)) {
                abandonAudioFocus();
                resolveBridgeCall(requestId, "{\"ok\":true}");
            }
        };

        executor.execute(() -> {
            File tempFile = null;
            try {
                if (base64Data == null || base64Data.trim().isEmpty()) {
                    finishError.run();
                    return;
                }
                String ext = ".wav";
                if (mimeType != null) {
                    String m = mimeType.toLowerCase(Locale.ROOT);
                    if (m.contains("mpeg") || m.contains("mp3")) ext = ".mp3";
                    else if (m.contains("ogg")) ext = ".ogg";
                    else if (m.contains("mp4") || m.contains("m4a")) ext = ".m4a";
                }
                byte[] audioBytes = Base64.decode(base64Data, Base64.DEFAULT);
                tempFile = File.createTempFile("neha_tts_", ext, getCacheDir());
                try (FileOutputStream fos = new FileOutputStream(tempFile)) {
                    fos.write(audioBytes);
                    fos.flush();
                }

                final File readyFile = tempFile;
                runOnUiThread(() -> {
                    try {
                        stopNativeAudioInternal();
                        requestAudioFocus();
                        activeTempAudioFile = readyFile;
                        activeMediaRequestId = requestId;

                        MediaPlayer mp = new MediaPlayer();
                        activeMediaPlayer = mp;
                        mp.setAudioAttributes(new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_MEDIA)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                .build());
                        mp.setDataSource(readyFile.getAbsolutePath());
                        mp.setVolume(1.0f, 1.0f);
                        mp.setOnPreparedListener(player -> {
                            try {
                                player.start();
                                notifyAudioStarted(requestId);
                                float clamped = Math.max(0.8f, Math.min(1.25f, speed));
                                if (Math.abs(clamped - 1.0f) > 0.02f) {
                                    try {
                                        PlaybackParams params = player.getPlaybackParams();
                                        params.setSpeed(clamped);
                                        player.setPlaybackParams(params);
                                    } catch (Exception ignored) {
                                    }
                                }
                            } catch (Exception e) {
                                if (requestId.equals(activeMediaRequestId)) {
                                    activeMediaRequestId = null;
                                }
                                stopNativeAudioInternal();
                                finishError.run();
                            }
                        });
                        mp.setOnCompletionListener(player -> {
                            if (requestId.equals(activeMediaRequestId)) {
                                activeMediaRequestId = null;
                            }
                            stopNativeAudioInternal();
                            finishOk.run();
                        });
                        mp.setOnErrorListener((player, what, extra) -> {
                            if (requestId.equals(activeMediaRequestId)) {
                                activeMediaRequestId = null;
                            }
                            stopNativeAudioInternal();
                            finishError.run();
                            return true;
                        });
                        mp.prepareAsync();
                    } catch (Exception e) {
                        if (requestId.equals(activeMediaRequestId)) {
                            activeMediaRequestId = null;
                        }
                        stopNativeAudioInternal();
                        finishError.run();
                    }
                });
            } catch (Exception e) {
                if (tempFile != null) {
                    try {
                        tempFile.delete();
                    } catch (Exception ignored) {
                    }
                }
                finishError.run();
            }
        });
    }

    private Locale resolveLocale(String langCode) {
        if (langCode == null || langCode.trim().isEmpty() || "auto".equalsIgnoreCase(langCode)) {
            return new Locale("en", "IN");
        }
        String normalized = langCode.trim().replace('_', '-');
        String[] parts = normalized.split("-");
        if (parts.length >= 2) {
            return new Locale(parts[0], parts[1]);
        }
        return new Locale(parts[0]);
    }

    private boolean isNetworkOnline() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network active = cm.getActiveNetwork();
            if (active == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(active);
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Exception ignored) {
            return false;
        }
    }

    private void pickBestFemaleNativeVoice(Locale targetLocale) {
        if (nativeTts == null) return;
        try {
            int avail = nativeTts.isLanguageAvailable(targetLocale);
            Locale chosenLocale = targetLocale;
            if (avail >= TextToSpeech.LANG_AVAILABLE) {
                nativeTts.setLanguage(targetLocale);
            } else {
                Locale enIn = new Locale("en", "IN");
                nativeTts.setLanguage(enIn);
                chosenLocale = enIn;
            }
            Set<Voice> voices = nativeTts.getVoices();
            if (voices == null || voices.isEmpty()) return;

            boolean online = isNetworkOnline();
            String wantLang = chosenLocale.getLanguage().toLowerCase(Locale.ROOT);
            Voice best = null;
            int bestScore = -1;
            for (Voice v : voices) {
                if (v == null || v.getLocale() == null) continue;
                String vLang = v.getLocale().getLanguage().toLowerCase(Locale.ROOT);
                if (!vLang.equals(wantLang)) continue;
                if (!online && v.isNetworkConnectionRequired()) continue;
                String name = v.getName() != null ? v.getName().toLowerCase(Locale.ROOT) : "";
                int score = 10;
                if (v.getLocale().getCountry().equalsIgnoreCase(chosenLocale.getCountry())) score += 5;
                // When online, strongly prefer Google's natural neural voices over robotic local formant voices
                if (online && (v.isNetworkConnectionRequired() || name.contains("network") || name.contains("wavenet"))) {
                    score += 8;
                } else if (!online && !v.isNetworkConnectionRequired()) {
                    score += 4;
                }
                if (v.getQuality() >= Voice.QUALITY_VERY_HIGH) score += 7;
                else if (v.getQuality() >= Voice.QUALITY_HIGH) score += 4;
                // Prefer known soft female Indian/Google voice tags (and penalize obvious male tags)
                if (name.contains("female") || name.contains("hif") || name.contains("hie")
                        || name.contains("hia") || name.contains("hid") || name.contains("ena")
                        || name.contains("enc") || name.contains("enf") || name.contains("sfg")
                        || name.contains("iad")) {
                    score += 6;
                }
                if (name.contains("male") && !name.contains("female")) {
                    score -= 10;
                }
                if (score > bestScore) {
                    bestScore = score;
                    best = v;
                }
            }
            if (best != null && bestScore >= 10) {
                nativeTts.setVoice(best);
            }
        } catch (Exception ignored) {
        }
    }

    private void speakNativeTtsInternal(String requestId, String text, String langCode, float rate, float pitch) {
        runOnUiThread(() -> {
            if (!nativeTtsReady || nativeTts == null || text == null || text.trim().isEmpty()) {
                resolveBridgeCall(requestId, "{\"ok\":false,\"error\":\"Native TTS unavailable\"}");
                return;
            }
            try {
                stopNativeAudioInternal();
                requestAudioFocus();
                pickBestFemaleNativeVoice(resolveLocale(langCode));
                nativeTts.setSpeechRate(Math.max(0.75f, Math.min(1.3f, rate)));
                nativeTts.setPitch(Math.max(0.85f, Math.min(1.35f, pitch)));
                activeTtsRequestId = requestId;
                int res = nativeTts.speak(text.trim(), TextToSpeech.QUEUE_FLUSH, null, requestId);
                if (res != TextToSpeech.SUCCESS) {
                    activeTtsRequestId = null;
                    abandonAudioFocus();
                    resolveBridgeCall(requestId, "{\"ok\":false,\"error\":\"Native TTS failed to start\"}");
                }
            } catch (Exception e) {
                activeTtsRequestId = null;
                abandonAudioFocus();
                resolveBridgeCall(requestId, "{\"ok\":false,\"error\":\"Native TTS exception\"}");
            }
        });
    }

    private void handleWebPermissionRequest(PermissionRequest request) {
        String[] resources = request.getResources();
        List<String> neededPerms = new ArrayList<>();
        for (String res : resources) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)
                    && ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                    != PackageManager.PERMISSION_GRANTED) {
                neededPerms.add(Manifest.permission.RECORD_AUDIO);
            } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)
                    && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
                    != PackageManager.PERMISSION_GRANTED) {
                neededPerms.add(Manifest.permission.CAMERA);
            }
        }
        if (neededPerms.isEmpty()) {
            request.grant(resources);
        } else {
            if (pendingWebPermissionRequest != null) {
                pendingWebPermissionRequest.deny();
            }
            pendingWebPermissionRequest = request;
            mediaPermissionLauncher.launch(neededPerms.toArray(new String[0]));
        }
    }

    private void handleMediaPermissionsResult(Map<String, Boolean> result) {
        if (pendingWebPermissionRequest == null) return;
        PermissionRequest req = pendingWebPermissionRequest;
        pendingWebPermissionRequest = null;

        List<String> grantedResources = new ArrayList<>();
        for (String res : req.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                        == PackageManager.PERMISSION_GRANTED) {
                    grantedResources.add(res);
                }
            } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
                        == PackageManager.PERMISSION_GRANTED) {
                    grantedResources.add(res);
                }
            } else {
                grantedResources.add(res);
            }
        }
        if (!grantedResources.isEmpty()) {
            req.grant(grantedResources.toArray(new String[0]));
        } else {
            req.deny();
        }
    }

    @Nullable
    private WebResourceResponse handleAssetRequest(@NonNull String rawPath) {
        String cleanPath = rawPath;
        if (cleanPath.startsWith("/")) {
            cleanPath = cleanPath.substring(1);
        }
        int qIdx = cleanPath.indexOf('?');
        if (qIdx >= 0) cleanPath = cleanPath.substring(0, qIdx);
        int hIdx = cleanPath.indexOf('#');
        if (hIdx >= 0) cleanPath = cleanPath.substring(0, hIdx);

        if (cleanPath.isEmpty()) {
            cleanPath = "index.html";
        }
        if (cleanPath.contains("..")) {
            return null;
        }

        String assetPath = "www/" + cleanPath;
        try {
            InputStream is = getAssets().open(assetPath);
            return new WebResourceResponse(guessMimeType(cleanPath), "UTF-8", is);
        } catch (IOException notFound) {
            String lastSegment = cleanPath.substring(cleanPath.lastIndexOf('/') + 1);
            if (!lastSegment.contains(".")) {
                try {
                    InputStream indexStream = getAssets().open("www/index.html");
                    return new WebResourceResponse("text/html", "UTF-8", indexStream);
                } catch (IOException ignored) {
                    return null;
                }
            }
            return null;
        }
    }

    private String guessMimeType(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        if (lower.endsWith(".wasm")) return "application/wasm";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".mp4")) return "video/mp4";
        if (lower.endsWith(".webm")) return "video/webm";
        if (lower.endsWith(".glb")) return "model/gltf-binary";
        if (lower.endsWith(".gltf")) return "model/gltf+json";

        String ext = MimeTypeMap.getFileExtensionFromUrl(lower);
        String guessed = ext != null ? MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) : null;
        return guessed != null ? guessed : "application/octet-stream";
    }

    private void openExternalUri(Uri uri) {
        try {
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
            Intent intent;
            if ("tel".equals(scheme)) {
                intent = new Intent(Intent.ACTION_DIAL, uri);
            } else {
                intent = new Intent(Intent.ACTION_VIEW, uri);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception ignored) {
        }
    }

    private void launchVoiceGuardianService() {
        try {
            Intent svc = new Intent(this, VoiceGuardianService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svc);
            } else {
                startService(svc);
            }
        } catch (Exception ignored) {
        }
    }

    private void notifyAudioStarted(String requestId) {
        runOnUiThread(() -> {
            if (webView == null) return;
            String js = "window.__nehaNativeAudioStarted && window.__nehaNativeAudioStarted("
                    + JSONObject.quote(requestId) + ");";
            webView.evaluateJavascript(js, null);
        });
    }

    private void resolveBridgeCall(String requestId, String jsonPayload) {
        runOnUiThread(() -> {
            if (webView == null) return;
            String js = "window.__nehaNativeResolve && window.__nehaNativeResolve("
                    + JSONObject.quote(requestId) + ","
                    + JSONObject.quote(jsonPayload) + ");";
            webView.evaluateJavascript(js, null);
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.evaluateJavascript("window.dispatchEvent(new Event('neha-native-resume'));", null);
        }
    }

    @Override
    protected void onDestroy() {
        stopNativeAudioInternal();
        if (nativeTts != null) {
            try {
                nativeTts.shutdown();
            } catch (Exception ignored) {
            }
            nativeTts = null;
        }
        if (localModelManager != null) {
            localModelManager.shutdown();
            localModelManager = null;
        }
        executor.shutdownNow();
        if (pendingWebPermissionRequest != null) {
            pendingWebPermissionRequest.deny();
            pendingWebPermissionRequest = null;
        }
        if (webView != null) {
            webView.removeJavascriptInterface("NehaNative");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    public final class NehaNativeBridge {

        @JavascriptInterface
        public boolean isNativeAndroid() {
            return true;
        }

        @JavascriptInterface
        public boolean hasApiKey() {
            String key = KeystoreHelper.readApiKey(MainActivity.this);
            return key != null && !key.trim().isEmpty();
        }

        @JavascriptInterface
        public void openApiKeyScreen() {
            runOnUiThread(() -> startActivity(new Intent(MainActivity.this, ApiKeyActivity.class)));
        }

        @JavascriptInterface
        public void openAccessibilitySettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void startVoiceGuardian() {
            runOnUiThread(() -> {
                List<String> needed = new ArrayList<>();
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                        != PackageManager.PERMISSION_GRANTED) {
                    needed.add(Manifest.permission.RECORD_AUDIO);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                        && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
                    needed.add(Manifest.permission.POST_NOTIFICATIONS);
                }
                if (needed.isEmpty()) {
                    launchVoiceGuardianService();
                } else {
                    guardianPermissionLauncher.launch(needed.toArray(new String[0]));
                }
            });
        }

        @JavascriptInterface
        public void stopVoiceGuardian() {
            runOnUiThread(() -> {
                try {
                    stopService(new Intent(MainActivity.this, VoiceGuardianService.class));
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public boolean setTorch(boolean enabled) {
            return AppLauncherHelper.setTorchEnabled(MainActivity.this, enabled);
        }

        @JavascriptInterface
        public boolean launchApp(String appName) {
            if (appName == null || appName.trim().isEmpty()) return false;
            return AppLauncherHelper.launchAppByName(MainActivity.this, appName.trim());
        }

        @JavascriptInterface
        public boolean isAccessibilityEnabled() {
            return NehaAccessibilityService.isEnabled();
        }

        @JavascriptInterface
        public boolean openPlayStoreApp(String query, String mode) {
            boolean isUpdate = "update".equalsIgnoreCase(mode);
            return AppLauncherHelper.openPlayStore(MainActivity.this, query, isUpdate);
        }

        @JavascriptInterface
        public boolean uninstallApp(String appName) {
            return AppLauncherHelper.promptUninstallApp(MainActivity.this, appName);
        }

        @JavascriptInterface
        public boolean performGesture(String gesture, double xPercent, double yPercent, String targetText) {
            return NehaAccessibilityService.performGestureAction(
                    gesture,
                    (float) xPercent,
                    (float) yPercent,
                    targetText
            );
        }

        @JavascriptInterface
        public String getDeviceHealthJson() {
            return DeviceHealthHelper.getHealthJson(MainActivity.this);
        }

        @JavascriptInterface
        public void callChatAsync(String requestId, String payloadJson) {
            executor.execute(() -> {
                String apiKey = KeystoreHelper.readApiKey(MainActivity.this);
                String resultJson = geminiClient.sendRichChatSync(apiKey, payloadJson);
                resolveBridgeCall(requestId, resultJson);
            });
        }

        @JavascriptInterface
        public void callTtsAsync(String requestId, String payloadJson) {
            executor.execute(() -> {
                String apiKey = KeystoreHelper.readApiKey(MainActivity.this);
                String resultJson = geminiClient.synthesizeTtsSync(apiKey, payloadJson);
                resolveBridgeCall(requestId, resultJson);
            });
        }

        @JavascriptInterface
        public void callTranscribeAsync(String requestId, String payloadJson) {
            executor.execute(() -> {
                String apiKey = KeystoreHelper.readApiKey(MainActivity.this);
                String resultJson = geminiClient.transcribeAudioSync(apiKey, payloadJson);
                resolveBridgeCall(requestId, resultJson);
            });
        }

        @JavascriptInterface
        public void playAudioBase64Async(String requestId, String base64Data, String mimeType, double speed) {
            playAudioBase64Internal(requestId, base64Data, mimeType, (float) speed);
        }

        @JavascriptInterface
        public void speakNativeTtsAsync(String requestId, String text, String langCode, double rate, double pitch) {
            speakNativeTtsInternal(requestId, text, langCode, (float) rate, (float) pitch);
        }

        @JavascriptInterface
        public void stopNativeAudio() {
            runOnUiThread(MainActivity.this::stopNativeAudioInternal);
        }

        @JavascriptInterface
        public boolean shareMediaFile(String base64Data, String mimeType, String title) {
            return MediaStudioHelper.shareMediaFile(MainActivity.this, base64Data, mimeType, title);
        }

        @JavascriptInterface
        public boolean saveMediaToGallery(String base64Data, String mimeType, String filename) {
            return MediaStudioHelper.saveMediaToGallery(MainActivity.this, base64Data, mimeType, filename);
        }

        @JavascriptInterface
        public String getDeviceSpecsJson() {
            return MediaStudioHelper.getDeviceSpecsJson(MainActivity.this);
        }

        @JavascriptInterface
        public String getMediaStatusJson() {
            String apiKey = KeystoreHelper.readApiKey(MainActivity.this);
            return geminiClient.getMediaStatusJson(apiKey);
        }

        @JavascriptInterface
        public void callEnhancePromptAsync(String requestId, String payloadJson) {
            executor.execute(() -> {
                String apiKey = KeystoreHelper.readApiKey(MainActivity.this);
                String resultJson = geminiClient.enhancePromptSync(apiKey, payloadJson);
                resolveBridgeCall(requestId, resultJson);
            });
        }

        @JavascriptInterface
        public void callSuggestEditAsync(String requestId, String payloadJson) {
            executor.execute(() -> {
                String apiKey = KeystoreHelper.readApiKey(MainActivity.this);
                String resultJson = geminiClient.suggestEditSync(apiKey, payloadJson);
                resolveBridgeCall(requestId, resultJson);
            });
        }

        @JavascriptInterface
        public void callGenerateImageAsync(String requestId, String payloadJson) {
            executor.execute(() -> {
                String apiKey = KeystoreHelper.readApiKey(MainActivity.this);
                String resultJson = geminiClient.generateImageSync(apiKey, payloadJson);
                resolveBridgeCall(requestId, resultJson);
            });
        }

        @JavascriptInterface
        public void callGenerateVideoAsync(String requestId, String payloadJson) {
            executor.execute(() -> {
                String apiKey = KeystoreHelper.readApiKey(MainActivity.this);
                String resultJson = geminiClient.generateVideoSync(apiKey, payloadJson);
                resolveBridgeCall(requestId, resultJson);
            });
        }

        @JavascriptInterface
        public String getLocalLlmCapabilitiesJson() {
            return localModelManager != null ? localModelManager.getCapabilitiesJson() : "{}";
        }

        @JavascriptInterface
        public String listInstalledLocalModelsJson() {
            return localModelManager != null ? localModelManager.listInstalledJson() : "{}";
        }

        @JavascriptInterface
        public void searchHuggingFaceModelsAsync(String requestId, String query, int limit) {
            executor.execute(() -> {
                String res = localModelManager != null
                        ? localModelManager.searchHuggingFaceJson(query, limit)
                        : "{\"ok\":false,\"error\":\"LocalModelManager unavailable\"}";
                resolveBridgeCall(requestId, res);
            });
        }

        @JavascriptInterface
        public void startLocalModelDownload(String modelId, String downloadUrl, String filename, long expectedBytes) {
            if (localModelManager == null) return;
            localModelManager.startDownload(modelId, downloadUrl, filename, expectedBytes, (id, stateJson) -> runOnUiThread(() -> {
                if (webView == null) return;
                String js = "window.__nehaLocalModelProgress && window.__nehaLocalModelProgress("
                        + JSONObject.quote(id) + "," + JSONObject.quote(stateJson) + ");";
                webView.evaluateJavascript(js, null);
            }));
        }

        @JavascriptInterface
        public void pauseLocalModelDownload(String modelId) {
            if (localModelManager != null) localModelManager.pauseDownload(modelId);
        }

        @JavascriptInterface
        public void cancelLocalModelDownload(String modelId) {
            if (localModelManager != null) localModelManager.cancelDownload(modelId);
        }

        @JavascriptInterface
        public boolean deleteLocalModel(String modelId) {
            return localModelManager != null && localModelManager.deleteModel(modelId);
        }

        @JavascriptInterface
        public boolean saveChatThreadsJson(String threadsJson) {
            return chatDb != null && chatDb.saveThreadsJson(threadsJson);
        }

        @JavascriptInterface
        public String loadChatThreadsJson() {
            return chatDb != null ? chatDb.loadThreadsJson() : "[]";
        }

        @JavascriptInterface
        public void callDirectChatAsync(String requestId, String payloadJson) {
            executor.execute(() -> {
                String apiKey = KeystoreHelper.readApiKey(MainActivity.this);
                String resultJson = geminiClient.sendDirectChatSync(apiKey, payloadJson);
                resolveBridgeCall(requestId, resultJson);
            });
        }

        @JavascriptInterface
        public boolean saveTopicLessonsJson(String lessonsJson) {
            return topicDb != null && topicDb.saveLessonsJson(lessonsJson);
        }

        @JavascriptInterface
        public String loadTopicLessonsJson() {
            return topicDb != null ? topicDb.loadLessonsJson() : "[]";
        }

        @JavascriptInterface
        public void callTopicOutlineAsync(String requestId, String payloadJson) {
            executor.execute(() -> {
                String apiKey = KeystoreHelper.readApiKey(MainActivity.this);
                String resultJson = geminiClient.generateTopicOutlineSync(apiKey, payloadJson);
                resolveBridgeCall(requestId, resultJson);
            });
        }

        @JavascriptInterface
        public void callTopicDoubtAsync(String requestId, String payloadJson) {
            executor.execute(() -> {
                String apiKey = KeystoreHelper.readApiKey(MainActivity.this);
                String resultJson = geminiClient.answerTopicDoubtSync(apiKey, payloadJson);
                resolveBridgeCall(requestId, resultJson);
            });
        }

        @JavascriptInterface
        public void openExternalUrl(String url) {
            if (url == null || url.trim().isEmpty()) return;
            runOnUiThread(() -> openExternalUri(Uri.parse(url.trim())));
        }
    }
}
