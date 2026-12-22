package com.neha.ai.ui;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.widget.ImageButton;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.google.android.material.button.MaterialButton;
import com.neha.ai.R;
import com.neha.ai.ai.GeminiClient;
import com.neha.ai.security.KeystoreHelper;
import com.neha.ai.system.AppLauncherHelper;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;

public class MainActivity extends AppCompatActivity implements TextToSpeech.OnInitListener {

    private static final int REQ_AUDIO = 101;
    private NehaOrbView orbView;
    private TextView tvGreeting, tvDate, tvClock, tvTranscript;
    private MaterialButton btnStartStop;
    private SpeechRecognizer speechRecognizer;
    private TextToSpeech tts;
    private final GeminiClient geminiClient = new GeminiClient();
    private final Handler clockHandler = new Handler(Looper.getMainLooper());
    private boolean isListening = false;

    private final Runnable clockTick = new Runnable() {
        @Override
        public void run() {
            Date now = new Date();
            tvDate.setText(new SimpleDateFormat("EEEE, dd MMMM yyyy", Locale.getDefault()).format(now));
            tvClock.setText(new SimpleDateFormat("hh:mm:ss a", Locale.getDefault()).format(now));
            int hr = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
            String greet = hr < 12 ? "GOOD MORNING" : hr < 14 ? "GOOD NOON" : hr < 17 ? "GOOD AFTERNOON" : hr < 21 ? "GOOD EVENING" : "GOOD NIGHT";
            String name = "";
            try { name = new KeystoreHelper(MainActivity.this).getUserName(); } catch (Exception ignored) {}
            tvGreeting.setText(name.isEmpty() ? greet : greet + " · " + name);
            clockHandler.postDelayed(this, 1000);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        tvGreeting = findViewById(R.id.tvGreeting);
        tvDate = findViewById(R.id.tvDate);
        tvClock = findViewById(R.id.tvClock);
        tvTranscript = findViewById(R.id.tvTranscript);
        orbView = findViewById(R.id.nehaOrb);
        btnStartStop = findViewById(R.id.btnStartStop);
        ImageButton btnSettings = findViewById(R.id.btnSettings);

        tts = new TextToSpeech(this, this);
        btnSettings.setOnClickListener(v -> startActivity(new Intent(this, SettingsActivity.class)));
        btnStartStop.setOnClickListener(v -> toggleVoice());

        clockHandler.post(clockTick);
    }

    private void toggleVoice() {
        if (isListening) {
            stopVoice();
            return;
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.RECORD_AUDIO}, REQ_AUDIO);
            return;
        }
        startVoice();
    }

    private void startVoice() {
        isListening = true;
        btnStartStop.setText("STOP");
        orbView.setOrbState(NehaOrbView.State.LISTENING);

        if (speechRecognizer == null) {
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
            speechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) { orbView.setAudioLevel(Math.max(0f, rmsdB / 10f)); }
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onError(int error) {
                    isListening = false;
                    btnStartStop.setText("START");
                    orbView.setOrbState(NehaOrbView.State.IDLE);
                }
                @Override public void onResults(Bundle results) {
                    ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (matches != null && !matches.isEmpty()) {
                        handleSpokenText(matches.get(0));
                    }
                    isListening = false;
                    btnStartStop.setText("START");
                }
                @Override public void onPartialResults(Bundle partialResults) {}
                @Override public void onEvent(int eventType, Bundle params) {}
            });
        }

        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault());
        speechRecognizer.startListening(intent);
    }

    private void stopVoice() {
        isListening = false;
        btnStartStop.setText("START");
        orbView.setOrbState(NehaOrbView.State.IDLE);
        if (speechRecognizer != null) speechRecognizer.stopListening();
    }

    private void handleSpokenText(String text) {
        appendLine("You: " + text);
        String lower = text.toLowerCase(Locale.ROOT);
        if (lower.startsWith("open ")) {
            String target = lower.replace("open ", "").trim();
            if (AppLauncherHelper.launchAppByName(this, target)) {
                speak("Opening " + target);
                return;
            }
        }
        if (lower.contains("flashlight on") || lower.contains("torch on")) {
            AppLauncherHelper.setTorchEnabled(this, true);
            speak("Flashlight turned on");
            return;
        }
        if (lower.contains("flashlight off") || lower.contains("torch off")) {
            AppLauncherHelper.setTorchEnabled(this, false);
            speak("Flashlight turned off");
            return;
        }

        orbView.setOrbState(NehaOrbView.State.THINKING);
        String apiKey = KeystoreHelper.readApiKey(this);
        geminiClient.sendMessage(apiKey, text, new GeminiClient.ResponseCallback() {
            @Override
            public void onSuccess(String replyText) {
                appendLine("Neha: " + replyText);
                speak(replyText);
            }

            @Override
            public void onError(String message) {
                appendLine("Error: " + message);
                orbView.setOrbState(NehaOrbView.State.IDLE);
            }
        });
    }

    private void appendLine(String line) {
        String existing = tvTranscript.getText().toString();
        tvTranscript.setText(existing.isEmpty() ? line : existing + "\n\n" + line);
    }

    private void speak(String text) {
        orbView.setOrbState(NehaOrbView.State.SPEAKING);
        if (tts != null) tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "neha_utt");
    }

    @Override
    public void onInit(int status) {
        if (status == TextToSpeech.SUCCESS && tts != null) {
            tts.setLanguage(new Locale("hi", "IN"));
        }
    }

    @Override
    protected void onDestroy() {
        clockHandler.removeCallbacks(clockTick);
        if (speechRecognizer != null) speechRecognizer.destroy();
        if (tts != null) tts.shutdown();
        super.onDestroy();
    }
}
