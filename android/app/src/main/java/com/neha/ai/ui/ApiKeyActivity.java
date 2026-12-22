package com.neha.ai.ui;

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
}
