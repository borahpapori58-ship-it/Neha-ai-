package com.neha.ai.ui;

import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;

public class LoginActivity extends AppCompatActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#050614"));
        root.setPadding(64, 64, 64, 64);

        TextView title = new TextView(this);
        title.setText("NEHA AI");
        title.setTextColor(Color.WHITE);
        title.setTextSize(34f);
        title.setGravity(Gravity.CENTER);

        TextView sub = new TextView(this);
        sub.setText("Your Smart Companion");
        sub.setTextColor(Color.parseColor("#E879F9"));
        sub.setTextSize(16f);
        sub.setPadding(0, 8, 0, 56);
        sub.setGravity(Gravity.CENTER);

        Button btnGuest = new Button(this);
        btnGuest.setText("Continue as Guest");
        btnGuest.setBackgroundColor(Color.parseColor("#06B6D4"));
        btnGuest.setTextColor(Color.parseColor("#020617"));
        btnGuest.setOnClickListener(v -> {
            startActivity(new Intent(this, ProfileActivity.class));
            finish();
        });

        root.addView(title);
        root.addView(sub);
        root.addView(btnGuest);
        setContentView(root);
    }
}
