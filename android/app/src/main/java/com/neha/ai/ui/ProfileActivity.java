package com.neha.ai.ui;

import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import com.neha.ai.security.KeystoreHelper;

public class ProfileActivity extends AppCompatActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#050614"));
        root.setPadding(56, 80, 56, 56);

        TextView heading = new TextView(this);
        heading.setText("Profile Setup (Optional)");
        heading.setTextColor(Color.WHITE);
        heading.setTextSize(22f);
        heading.setPadding(0, 0, 0, 32);

        EditText etName = makeInput("Name");
        EditText etGender = makeInput("Gender");
        EditText etCaste = makeInput("Caste");
        EditText etAge = makeInput("Age");

        Button btnSave = new Button(this);
        btnSave.setText("Save & Start NEHA");
        btnSave.setBackgroundColor(Color.parseColor("#06B6D4"));
        btnSave.setTextColor(Color.parseColor("#020617"));
        btnSave.setOnClickListener(v -> {
            try {
                new KeystoreHelper(this).saveProfile(
                        etName.getText().toString(),
                        etGender.getText().toString(),
                        etCaste.getText().toString(),
                        etAge.getText().toString()
                );
            } catch (Exception ignored) {
            }
            startActivity(new Intent(this, MainActivity.class));
            finish();
        });

        root.addView(heading);
        root.addView(etName);
        root.addView(etGender);
        root.addView(etCaste);
        root.addView(etAge);
        root.addView(btnSave);
        setContentView(root);
    }

    private EditText makeInput(String hint) {
        EditText et = new EditText(this);
        et.setHint(hint);
        et.setTextColor(Color.WHITE);
        et.setHintTextColor(Color.parseColor("#94A3B8"));
        et.setPadding(24, 24, 24, 24);
        return et;
    }
}
