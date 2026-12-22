package com.neha.ai.ui;

import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.provider.Settings;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import com.neha.ai.services.VoiceGuardianService;
import com.neha.ai.system.DeviceHealthHelper;

public class SettingsActivity extends AppCompatActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#050614"));
        root.setPadding(48, 64, 48, 48);

        TextView title = new TextView(this);
        title.setText("Settings");
        title.setTextColor(Color.WHITE);
        title.setTextSize(26f);
        title.setPadding(0, 0, 0, 24);

        TextView health = new TextView(this);
        health.setTextColor(Color.parseColor("#67E8F9"));
        health.setTextSize(13f);
        health.setPadding(0, 0, 0, 32);
        health.setText(
                "Battery: " + DeviceHealthHelper.getBatterySummary(this) + "\n" +
                "RAM: " + DeviceHealthHelper.getAvailableRamSummary(this) + "\n" +
                "Storage: " + DeviceHealthHelper.getStorageSummary()
        );

        Button btnApiKey = makeBtn("Gemini API Key (Google AI Studio)");
        btnApiKey.setOnClickListener(v -> startActivity(new Intent(this, ApiKeyActivity.class)));

        Button btnAccess = makeBtn("Enable Accessibility Service (App & WhatsApp)");
        btnAccess.setOnClickListener(v -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)));

        Button btnGuardian = makeBtn("Start Voice Guardian Service");
        btnGuardian.setOnClickListener(v -> startForegroundService(new Intent(this, VoiceGuardianService.class)));

        Button btnProfile = makeBtn("Edit Profile");
        btnProfile.setOnClickListener(v -> startActivity(new Intent(this, ProfileActivity.class)));

        root.addView(title);
        root.addView(health);
        root.addView(btnApiKey);
        root.addView(btnAccess);
        root.addView(btnGuardian);
        root.addView(btnProfile);
        setContentView(root);
    }

    private Button makeBtn(String label) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        return b;
    }
}
