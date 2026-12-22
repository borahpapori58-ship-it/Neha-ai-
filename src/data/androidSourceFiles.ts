import type { AndroidSourceFile } from '../types';

export const ANDROID_SOURCE_FILES: AndroidSourceFile[] = [
  {
    path: 'settings.gradle',
    label: 'settings.gradle',
    language: 'gradle',
    phase: 'Phase 1',
    description: 'Gradle project definition for NEHA AI (Java-only Android project).',
    content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "NEHA AI"
include(":app")`,
  },
  {
    path: 'app/build.gradle',
    label: 'app/build.gradle',
    language: 'gradle',
    phase: 'Phase 1',
    description: 'App module Gradle config using Java 17 and AndroidX dependencies (no Kotlin).',
    content: `plugins {
    id 'com.android.application'
}

android {
    namespace 'com.neha.ai'
    compileSdk 35

    defaultConfig {
        applicationId "com.neha.ai"
        minSdk 26
        targetSdk 35
        versionCode 1
        versionName "1.0.0"
    }

    compileOptions {
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }

    buildFeatures {
        viewBinding true
    }
}

dependencies {
    implementation 'androidx.appcompat:appcompat:1.7.0'
    implementation 'com.google.android.material:material:1.12.0'
    implementation 'androidx.constraintlayout:constraintlayout:2.2.0'
    implementation 'androidx.recyclerview:recyclerview:1.3.2'
    implementation 'androidx.security:security-crypto:1.1.0-alpha06'
    implementation 'androidx.credentials:credentials:1.3.0'
    implementation 'androidx.credentials:credentials-play-services-auth:1.3.0'
    implementation 'com.google.android.libraries.identity.googleid:googleid:1.1.1'
    implementation 'com.squareup.okhttp3:okhttp:4.12.0'
    implementation 'org.json:json:20240303'
}`,
  },
  {
    path: 'app/src/main/AndroidManifest.xml',
    label: 'AndroidManifest.xml',
    language: 'xml',
    phase: 'Phase 1–4',
    description: 'Permissions, Activities, AccessibilityService, and foreground Voice Guardian service declarations.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />
    <uses-permission android:name="android.permission.CALL_PHONE" />
    <uses-permission android:name="android.permission.QUERY_ALL_PACKAGES" />

    <application
        android:allowBackup="false"
        android:icon="@mipmap/ic_launcher"
        android:label="NEHA AI"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:supportsRtl="true"
        android:theme="@style/Theme.NehaAI">

        <activity
            android:name=".ui.LoginActivity"
            android:exported="true"
            android:screenOrientation="portrait">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <activity
            android:name=".ui.ProfileActivity"
            android:exported="false" />

        <activity
            android:name=".ui.MainActivity"
            android:exported="false"
            android:launchMode="singleTop" />

        <activity
            android:name=".ui.SettingsActivity"
            android:exported="false" />

        <service
            android:name=".services.VoiceGuardianService"
            android:exported="false"
            android:foregroundServiceType="microphone" />

        <service
            android:name=".services.NehaAccessibilityService"
            android:exported="true"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/accessibility_service_config" />
        </service>
    </application>
</manifest>`,
  },
  {
    path: 'app/src/main/java/com/neha/ai/ui/NehaOrbView.java',
    label: 'NehaOrbView.java',
    language: 'java',
    phase: 'Phase 1',
    description: 'Native Android Canvas animated futuristic orb with idle, listening, thinking, and speaking states.',
    content: `package com.neha.ai.ui;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.util.AttributeSet;
import android.view.View;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

public class NehaOrbView extends View {

    public enum State {
        IDLE, LISTENING, THINKING, SPEAKING
    }

    private final Paint glowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint spherePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint rimPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint wavePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint arcPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint particlePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF arcBounds = new RectF();

    private State state = State.IDLE;
    private float phase = 0f;
    private float audioLevel = 0f;
    private long lastFrameMs = 0L;

    public NehaOrbView(Context context, @Nullable AttributeSet attrs) {
        super(context, attrs);
        rimPaint.setStyle(Paint.Style.STROKE);
        rimPaint.setStrokeWidth(4f);
        wavePaint.setStyle(Paint.Style.STROKE);
        wavePaint.setStrokeWidth(3f);
        arcPaint.setStyle(Paint.Style.STROKE);
        arcPaint.setStrokeCap(Paint.Cap.ROUND);

        textPaint.setColor(Color.parseColor("#F0F9FF"));
        textPaint.setTextAlign(Paint.Align.CENTER);
        textPaint.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        textPaint.setLetterSpacing(0.22f);
    }

    public void setOrbState(@NonNull State newState) {
        this.state = newState;
        invalidate();
    }

    public void setAudioLevel(float level) {
        this.audioLevel = Math.max(0f, Math.min(1f, level));
    }

    @Override
    protected void onDraw(@NonNull Canvas canvas) {
        super.onDraw(canvas);
        long now = android.os.SystemClock.uptimeMillis();
        if (lastFrameMs == 0L) lastFrameMs = now;
        float dt = Math.min(0.05f, (now - lastFrameMs) / 1000f);
        lastFrameMs = now;

        float speed = switch (state) {
            case LISTENING -> 1.3f;
            case THINKING -> 2.1f;
            case SPEAKING -> 1.6f;
            case IDLE -> 0.6f;
        };
        phase += dt * speed;

        float cx = getWidth() / 2f;
        float cy = getHeight() / 2f;
        float baseR = Math.min(getWidth(), getHeight()) * 0.28f;
        float pulse = (float) Math.sin(phase * 2.2) * 0.03f;
        float orbR = baseR * (1f + pulse + audioLevel * 0.08f);

        int coreColor = state == State.LISTENING
                ? Color.parseColor("#A5F3FC")
                : Color.parseColor("#7DD3FC");
        int midColor = state == State.SPEAKING
                ? Color.parseColor("#22D3EE")
                : Color.parseColor("#0EA5E9");
        int edgeColor = Color.parseColor("#1D4ED8");

        // Ambient glow
        glowPaint.setShader(new RadialGradient(
                cx, cy, orbR * 1.75f,
                new int[]{Color.argb(90, Color.red(midColor), Color.green(midColor), Color.blue(midColor)), Color.TRANSPARENT},
                new float[]{0.35f, 1f},
                Shader.TileMode.CLAMP
        ));
        canvas.drawCircle(cx, cy, orbR * 1.75f, glowPaint);

        // Moving circular ripple rings
        for (int i = 0; i < 3; i++) {
            float prog = (phase * 0.45f + i / 3f) % 1f;
            float r = orbR * (1.03f + prog * 0.55f);
            wavePaint.setColor(Color.argb((int) ((1f - prog) * 110), 125, 211, 252));
            canvas.drawCircle(cx, cy, r, wavePaint);
        }

        // Rotating orbital arcs
        arcPaint.setColor(Color.argb(state == State.THINKING ? 200 : 100, 165, 243, 252));
        arcPaint.setStrokeWidth(state == State.THINKING ? 5f : 2.5f);
        float arcR = orbR * 1.24f;
        arcBounds.set(cx - arcR, cy - arcR, cx + arcR, cy + arcR);
        for (int i = 0; i < 3; i++) {
            float start = (float) Math.toDegrees(phase) + i * 120f;
            canvas.drawArc(arcBounds, start, state == State.THINKING ? 62f : 38f, false, arcPaint);
        }

        // Sphere gradient body
        spherePaint.setShader(new RadialGradient(
                cx - orbR * 0.2f, cy - orbR * 0.25f, orbR,
                new int[]{coreColor, midColor, edgeColor, Color.parseColor("#071126")},
                new float[]{0f, 0.35f, 0.72f, 1f},
                Shader.TileMode.CLAMP
        ));
        canvas.drawCircle(cx, cy, orbR, spherePaint);

        rimPaint.setColor(Color.argb(190, 224, 242, 254));
        canvas.drawCircle(cx, cy, orbR, rimPaint);

        // Drifting particles
        for (int i = 0; i < 24; i++) {
            double a = (Math.PI * 2 * i / 24.0) + phase * (i % 2 == 0 ? 0.5 : -0.4);
            float pr = orbR * (0.95f + (i % 5) * 0.09f);
            float px = cx + (float) Math.cos(a) * pr;
            float py = cy + (float) Math.sin(a) * pr * 0.8f;
            particlePaint.setColor(Color.argb(140, 186, 230, 253));
            canvas.drawCircle(px, py, 2.6f + (i % 3), particlePaint);
        }

        // Center "NEHA" text
        textPaint.setTextSize(orbR * 0.34f);
        Paint.FontMetrics fm = textPaint.getFontMetrics();
        float textY = cy - (fm.ascent + fm.descent) / 2f;
        textPaint.setShadowLayer(18f, 0f, 0f, Color.parseColor("#38BDF8"));
        canvas.drawText("NEHA", cx, textY, textPaint);

        postInvalidateOnAnimation();
    }
}`,
  },
  {
    path: 'app/src/main/java/com/neha/ai/security/KeystoreHelper.java',
    label: 'KeystoreHelper.java',
    language: 'java',
    phase: 'Phase 2',
    description: 'Encrypted storage for Gemini API key and profile preferences backed by Android Keystore.',
    content: `package com.neha.ai.security;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;

import java.io.IOException;
import java.security.GeneralSecurityException;

public class KeystoreHelper {

    private static final String PREFS_NAME = "neha_secure_store";
    private static final String KEY_GEMINI_API = "gemini_api_key";

    private final SharedPreferences securePrefs;

    public KeystoreHelper(Context context) throws GeneralSecurityException, IOException {
        MasterKey masterKey = new MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build();

        this.securePrefs = EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        );
    }

    public void saveGeminiApiKey(String apiKey) {
        securePrefs.edit().putString(KEY_GEMINI_API, apiKey.trim()).apply();
    }

    public String getGeminiApiKey() {
        return securePrefs.getString(KEY_GEMINI_API, "");
    }

    public void clearGeminiApiKey() {
        securePrefs.edit().remove(KEY_GEMINI_API).apply();
    }
}`,
  },
  {
    path: 'app/src/main/java/com/neha/ai/ai/GeminiClient.java',
    label: 'GeminiClient.java',
    language: 'java',
    phase: 'Phase 2',
    description: 'OkHttp client invoking Gemini API securely using the user-configured key from Android Keystore.',
    content: `package com.neha.ai.ai;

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

    private static final String MODEL_NAME = "gemini-helium";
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

        try {
            String url = "https://generativelanguage.googleapis.com/v1beta/interactions";
            JSONObject payload = new JSONObject();
            payload.put("model", MODEL_NAME);
            payload.put("input", prompt);
            payload.put("system_instruction",
                    "You are NEHA, a warm, intelligent, multilingual female AI companion and Android assistant.");
            payload.put("store", false);

            Request request = new Request.Builder()
                    .url(url)
                    .addHeader("x-goog-api-key", apiKey.trim())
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
}`,
  },
  {
    path: 'app/src/main/java/com/neha/ai/services/NehaAccessibilityService.java',
    label: 'NehaAccessibilityService.java',
    language: 'java',
    phase: 'Phase 3',
    description: 'Native AccessibilityService supporting screen text reading, clicking accessible nodes, scrolling, and gesture taps.',
    content: `package com.neha.ai.services;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.os.Bundle;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import java.util.List;

public class NehaAccessibilityService extends AccessibilityService {

    private static NehaAccessibilityService instance;

    public static NehaAccessibilityService getInstance() {
        return instance;
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // React only when user-authorized actions query the active screen.
    }

    @Override
    public void onInterrupt() {
        // Graceful interrupt handler
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        instance = null;
    }

    public String readVisibleScreenText() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return "";
        StringBuilder sb = new StringBuilder();
        collectText(root, sb, 0);
        return sb.toString().trim();
    }

    private void collectText(AccessibilityNodeInfo node, StringBuilder sb, int depth) {
        if (node == null || depth > 20) return;
        CharSequence text = node.getText();
        if (text != null && text.length() > 0) {
            sb.append(text).append('\n');
        }
        for (int i = 0; i < node.getChildCount(); i++) {
            collectText(node.getChild(i), sb, depth + 1);
        }
    }

    public boolean clickNodeByText(String label) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        List<AccessibilityNodeInfo> matches = root.findAccessibilityNodeInfosByText(label);
        for (AccessibilityNodeInfo node : matches) {
            AccessibilityNodeInfo current = node;
            while (current != null && !current.isClickable()) {
                current = current.getParent();
            }
            if (current != null) {
                return current.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            }
        }
        return false;
    }

    public boolean enterTextInFocusedField(String value) {
        AccessibilityNodeInfo focused = findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (focused == null) return false;
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value);
        return focused.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
    }

    public void performTap(float x, float y) {
        Path tapPath = new Path();
        tapPath.moveTo(x, y);
        GestureDescription.StrokeDescription stroke =
                new GestureDescription.StrokeDescription(tapPath, 0, 120);
        GestureDescription gesture = new GestureDescription.Builder()
                .addStroke(stroke)
                .build();
        dispatchGesture(gesture, null, null);
    }

    public void scrollScreen(boolean down) {
        float x = getResources().getDisplayMetrics().widthPixels * 0.5f;
        float h = getResources().getDisplayMetrics().heightPixels;
        Path path = new Path();
        if (down) {
            path.moveTo(x, h * 0.72f);
            path.lineTo(x, h * 0.28f);
        } else {
            path.moveTo(x, h * 0.28f);
            path.lineTo(x, h * 0.72f);
        }
        GestureDescription gesture = new GestureDescription.Builder()
                .addStroke(new GestureDescription.StrokeDescription(path, 0, 320))
                .build();
        dispatchGesture(gesture, null, null);
    }
}`,
  },
  {
    path: 'app/src/main/java/com/neha/ai/services/VoiceGuardianService.java',
    label: 'VoiceGuardianService.java',
    language: 'java',
    phase: 'Phase 5',
    description: 'Foreground microphone service with visible privacy notification for user-authorized Voice Guardian mode.',
    content: `package com.neha.ai.services;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

public class VoiceGuardianService extends Service {

    private static final String CHANNEL_ID = "neha_voice_guardian";
    private static final int NOTIFICATION_ID = 1042;

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("NEHA Voice Guardian active")
                .setContentText("Microphone listening is enabled by your setting.")
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setOngoing(true)
                .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
        return START_STICKY;
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Voice Guardian",
                    NotificationManager.IMPORTANCE_LOW
            );
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}`,
  },
  {
    path: 'app/src/main/java/com/neha/ai/system/DeviceHealthHelper.java',
    label: 'DeviceHealthHelper.java',
    language: 'java',
    phase: 'Phase 4',
    description: 'Accurate BatteryManager, ActivityManager RAM, and StatFs storage reader.',
    content: `package com.neha.ai.system;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;
import android.os.Environment;
import android.os.StatFs;

public class DeviceHealthHelper {

    public static String getBatterySummary(Context context) {
        Intent status = context.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (status == null) return "Battery information unavailable";
        int level = status.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale = status.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
        int plugged = status.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
        int pct = scale > 0 ? Math.round((level * 100f) / scale) : -1;
        String chargingState = plugged > 0 ? "Charging" : "On battery";
        return pct + "% (" + chargingState + ")";
    }

    public static String getAvailableRamSummary(Context context) {
        ActivityManager am = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
        if (am == null) return "RAM info unavailable";
        ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
        am.getMemoryInfo(info);
        long freeMb = info.availMem / (1024 * 1024);
        long totalMb = info.totalMem / (1024 * 1024);
        return freeMb + " MB free of " + totalMb + " MB";
    }

    public static String getStorageSummary() {
        StatFs stat = new StatFs(Environment.getDataDirectory().getPath());
        long freeGb = (stat.getAvailableBytes()) / (1024L * 1024L * 1024L);
        long totalGb = (stat.getTotalBytes()) / (1024L * 1024L * 1024L);
        return freeGb + " GB free of " + totalGb + " GB";
    }
}`,
  },
  {
    path: 'app/src/main/res/layout/activity_main.xml',
    label: 'activity_main.xml',
    language: 'xml',
    phase: 'Phase 1',
    description: 'Strict minimalist main layout: live clock/date, Settings button, animated NEHA orb, single START/STOP button, and live transcript.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<androidx.constraintlayout.widget.ConstraintLayout xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:app="http://schemas.android.com/apk/res-auto"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="#060A12"
    android:padding="20dp">

    <LinearLayout
        android:id="@+id/clockContainer"
        android:layout_width="0dp"
        android:layout_height="wrap_content"
        android:orientation="vertical"
        app:layout_constraintStart_toStartOf="parent"
        app:layout_constraintEnd_toStartOf="@+id/btnSettings"
        app:layout_constraintTop_toTopOf="parent">

        <TextView
            android:id="@+id/tvDate"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:textColor="#94A3B8"
            android:textSize="13sp" />

        <TextView
            android:id="@+id/tvClock"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:textColor="#F8FAFC"
            android:textSize="32sp"
            android:textStyle="bold"
            android:fontFamily="monospace" />
    </LinearLayout>

    <ImageButton
        android:id="@+id/btnSettings"
        android:layout_width="48dp"
        android:layout_height="48dp"
        android:background="?attr/selectableItemBackgroundBorderless"
        android:contentDescription="Settings"
        android:src="@android:drawable/ic_menu_preferences"
        app:tint="#E2E8F0"
        app:layout_constraintEnd_toEndOf="parent"
        app:layout_constraintTop_toTopOf="parent" />

    <com.neha.ai.ui.NehaOrbView
        android:id="@+id/nehaOrb"
        android:layout_width="280dp"
        android:layout_height="280dp"
        android:layout_marginTop="12dp"
        app:layout_constraintTop_toBottomOf="@+id/clockContainer"
        app:layout_constraintStart_toStartOf="parent"
        app:layout_constraintEnd_toEndOf="parent" />

    <androidx.recyclerview.widget.RecyclerView
        android:id="@+id/rvTranscript"
        android:layout_width="0dp"
        android:layout_height="0dp"
        android:layout_marginTop="12dp"
        android:layout_marginBottom="16dp"
        app:layout_constraintTop_toBottomOf="@+id/nehaOrb"
        app:layout_constraintBottom_toTopOf="@+id/btnStartStop"
        app:layout_constraintStart_toStartOf="parent"
        app:layout_constraintEnd_toEndOf="parent" />

    <com.google.android.material.button.MaterialButton
        android:id="@+id/btnStartStop"
        android:layout_width="200dp"
        android:layout_height="52dp"
        android:text="START"
        android:textColor="#020617"
        app:backgroundTint="#06B6D4"
        app:cornerRadius="26dp"
        app:layout_constraintBottom_toBottomOf="parent"
        app:layout_constraintStart_toStartOf="parent"
        app:layout_constraintEnd_toEndOf="parent" />

</androidx.constraintlayout.widget.ConstraintLayout>`,
  },
  {
    path: 'app/src/main/res/xml/accessibility_service_config.xml',
    label: 'accessibility_service_config.xml',
    language: 'xml',
    phase: 'Phase 3',
    description: 'AccessibilityService capability XML allowing window text inspection and user-authorized gestures.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeWindowStateChanged|typeWindowContentChanged"
    android:accessibilityFeedbackType="feedbackSpoken"
    android:accessibilityFlags="flagReportViewIds|flagRetrieveInteractiveWindows"
    android:canPerformGestures="true"
    android:canRetrieveWindowContent="true"
    android:description="@string/accessibility_service_description"
    android:notificationTimeout="100" />`,
  },
  {
    path: 'app/src/main/java/com/neha/ai/ui/ApiKeyActivity.java',
    label: 'ApiKeyActivity.java',
    language: 'java',
    phase: 'Phase 1',
    description: 'Native Android screen to paste & save the Google AI Studio Gemini API key securely using Keystore encryption.',
    content: `package com.neha.ai.ui;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;
import androidx.appcompat.app.AppCompatActivity;
import com.neha.ai.R;
import com.neha.ai.security.KeystoreHelper;

public class ApiKeyActivity extends AppCompatActivity {
    private static final String AI_STUDIO_KEY_URL = "https://aistudio.google.com/app/apikey";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_api_key);

        EditText etApiKey = findViewById(R.id.etApiKey);
        Button btnSave = findViewById(R.id.btnSaveKey);
        TextView tvGetKeyLink = findViewById(R.id.tvGetKeyLink);

        btnSave.setOnClickListener(v -> {
            String key = etApiKey.getText() != null ? etApiKey.getText().toString().trim() : "";
            if (key.length() < 20) {
                Toast.makeText(this, "Please paste a valid Gemini API key.", Toast.LENGTH_SHORT).show();
                return;
            }
            try {
                KeystoreHelper.saveApiKey(this, key);
                etApiKey.setText("");
                Toast.makeText(this, "API key saved securely in Android Keystore.", Toast.LENGTH_SHORT).show();
                finish();
            } catch (Exception e) {
                Toast.makeText(this, "Failed to encrypt API key.", Toast.LENGTH_LONG).show();
            }
        });

        tvGetKeyLink.setOnClickListener(v -> {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(AI_STUDIO_KEY_URL));
            startActivity(intent);
        });
    }
}`,
  },
  {
    path: 'app/src/main/res/layout/activity_api_key.xml',
    label: 'activity_api_key.xml',
    language: 'xml',
    phase: 'Phase 1',
    description: 'Strict minimalist API Key layout containing only the input field, Save button, and Google AI Studio link.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:gravity="center_vertical"
    android:background="#060A12"
    android:padding="24dp">

    <EditText
        android:id="@+id/etApiKey"
        android:layout_width="match_parent"
        android:layout_height="52dp"
        android:hint="Paste Gemini API Key"
        android:textColor="#F8FAFC"
        android:textColorHint="#94A3B8"
        android:inputType="textPassword"
        android:paddingHorizontal="16dp" />

    <Button
        android:id="@+id/btnSaveKey"
        android:layout_width="match_parent"
        android:layout_height="50dp"
        android:layout_marginTop="16dp"
        android:text="Save"
        android:backgroundTint="#06B6D4"
        android:textColor="#020617" />

    <TextView
        android:id="@+id/tvGetKeyLink"
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:layout_marginTop="20dp"
        android:layout_gravity="center_horizontal"
        android:text="Get API Key from Google AI Studio"
        android:textColor="#38BDF8"
        android:textSize="14sp" />

</LinearLayout>`,
  },
  {
    path: 'app/src/main/java/com/neha/ai/system/AppLauncherHelper.java',
    label: 'AppLauncherHelper.java',
    language: 'java',
    phase: 'Phase 3',
    description: 'Launches any installed Android app by name, toggles hardware torch flashlight, and triggers dialer or web intents.',
    content: `package com.neha.ai.system;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.hardware.camera2.CameraManager;
import android.net.Uri;
import java.util.List;

public class AppLauncherHelper {

    public static boolean launchAppByName(Context ctx, String spokenName) {
        String target = spokenName.trim().toLowerCase();
        PackageManager pm = ctx.getPackageManager();
        List<ApplicationInfo> apps = pm.getInstalledApplications(PackageManager.GET_META_DATA);
        for (ApplicationInfo app : apps) {
            CharSequence label = pm.getApplicationLabel(app);
            if (label != null && label.toString().toLowerCase().contains(target)) {
                Intent launch = pm.getLaunchIntentForPackage(app.packageName);
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(launch);
                    return true;
                }
            }
        }
        return false;
    }

    public static boolean setTorchEnabled(Context ctx, boolean enabled) {
        try {
            CameraManager cm = (CameraManager) ctx.getSystemService(Context.CAMERA_SERVICE);
            if (cm != null && cm.getCameraIdList().length > 0) {
                cm.setTorchMode(cm.getCameraIdList()[0], enabled);
                return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    public static void dialPhone(Context ctx, String phoneNumber) {
        String cleaned = phoneNumber.replaceAll("[^0-9+]", "");
        Intent intent = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + cleaned));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
    }

    public static void openUrl(Context ctx, String url) {
        if (!url.startsWith("https://") && !url.startsWith("http://")) return;
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
    }
}`,
  },
  {
    path: 'app/src/main/java/com/neha/ai/system/WhatsAppAccessibilityController.java',
    label: 'WhatsAppAccessibilityController.java',
    language: 'java',
    phase: 'Phase 4',
    description: 'User-authorized AccessibilityService helper that opens a WhatsApp chat intent and taps Send when the user enables Accessibility permission.',
    content: `package com.neha.ai.system;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.accessibility.AccessibilityNodeInfo;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;

/**
 * Requires explicit user activation of NEHA's AccessibilityService in Android Settings.
 * Opens the requested WhatsApp chat via official deep-link and assists with tapping Send
 * only for messages directly spoken by the user.
 */
public class WhatsAppAccessibilityController {

    private static volatile boolean pendingAutoSend = false;

    public static void prepareAndOpenWhatsApp(Context ctx, String phoneDigits, String message) {
        try {
            String digits = phoneDigits.replaceAll("[^0-9]", "");
            String encoded = URLEncoder.encode(message, StandardCharsets.UTF_8.name());
            String uri = "https://api.whatsapp.com/send?phone=" + digits + "&text=" + encoded;
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(uri));
            intent.setPackage("com.whatsapp");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            pendingAutoSend = true;
            ctx.startActivity(intent);
        } catch (Exception ignored) {
            pendingAutoSend = false;
        }
    }

    public static void onWhatsAppWindowUpdated(AccessibilityNodeInfo root) {
        if (!pendingAutoSend || root == null) return;
        List<AccessibilityNodeInfo> sendButtons = root.findAccessibilityNodeInfosByViewId("com.whatsapp:id/send");
        if (sendButtons != null && !sendButtons.isEmpty()) {
            for (AccessibilityNodeInfo btn : sendButtons) {
                if (btn.isClickable() && btn.isEnabled()) {
                    pendingAutoSend = false;
                    btn.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                    break;
                }
            }
        }
    }
}`,
  },
];
