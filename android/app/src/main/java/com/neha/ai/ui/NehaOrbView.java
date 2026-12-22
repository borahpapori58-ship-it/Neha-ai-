package com.neha.ai.ui;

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

        float speed;
        switch (state) {
            case LISTENING:
                speed = 1.3f;
                break;
            case THINKING:
                speed = 2.1f;
                break;
            case SPEAKING:
                speed = 1.6f;
                break;
            default:
                speed = 0.6f;
                break;
        }
        phase += dt * speed;

        float cx = getWidth() / 2f;
        float cy = getHeight() / 2f;
        float baseR = Math.min(getWidth(), getHeight()) * 0.28f;
        float pulse = (float) Math.sin(phase * 2.2) * 0.03f;
        float orbR = baseR * (1f + pulse + audioLevel * 0.08f);

        int coreColor = state == State.LISTENING
                ? Color.parseColor("#E879F9")
                : Color.parseColor("#7DD3FC");
        int midColor = state == State.SPEAKING
                ? Color.parseColor("#22D3EE")
                : Color.parseColor("#7C3AED");
        int edgeColor = Color.parseColor("#1D4ED8");

        glowPaint.setShader(new RadialGradient(
                cx, cy, orbR * 1.75f,
                new int[]{Color.argb(95, Color.red(midColor), Color.green(midColor), Color.blue(midColor)), Color.TRANSPARENT},
                new float[]{0.35f, 1f},
                Shader.TileMode.CLAMP
        ));
        canvas.drawCircle(cx, cy, orbR * 1.75f, glowPaint);

        for (int i = 0; i < 3; i++) {
            float prog = (phase * 0.45f + i / 3f) % 1f;
            float r = orbR * (1.03f + prog * 0.55f);
            wavePaint.setColor(Color.argb((int) ((1f - prog) * 110), 125, 211, 252));
            canvas.drawCircle(cx, cy, r, wavePaint);
        }

        arcPaint.setColor(Color.argb(state == State.THINKING ? 200 : 100, 165, 243, 252));
        arcPaint.setStrokeWidth(state == State.THINKING ? 5f : 2.5f);
        float arcR = orbR * 1.24f;
        arcBounds.set(cx - arcR, cy - arcR, cx + arcR, cy + arcR);
        for (int i = 0; i < 3; i++) {
            float start = (float) Math.toDegrees(phase) + i * 120f;
            canvas.drawArc(arcBounds, start, state == State.THINKING ? 62f : 38f, false, arcPaint);
        }

        spherePaint.setShader(new RadialGradient(
                cx - orbR * 0.2f, cy - orbR * 0.25f, orbR,
                new int[]{coreColor, midColor, edgeColor, Color.parseColor("#071126")},
                new float[]{0f, 0.35f, 0.72f, 1f},
                Shader.TileMode.CLAMP
        ));
        canvas.drawCircle(cx, cy, orbR, spherePaint);

        rimPaint.setColor(Color.argb(190, 224, 242, 254));
        canvas.drawCircle(cx, cy, orbR, rimPaint);

        for (int i = 0; i < 24; i++) {
            double a = (Math.PI * 2 * i / 24.0) + phase * (i % 2 == 0 ? 0.5 : -0.4);
            float pr = orbR * (0.95f + (i % 5) * 0.09f);
            float px = cx + (float) Math.cos(a) * pr;
            float py = cy + (float) Math.sin(a) * pr * 0.8f;
            particlePaint.setColor(Color.argb(140, 186, 230, 253));
            canvas.drawCircle(px, py, 2.6f + (i % 3), particlePaint);
        }

        textPaint.setTextSize(orbR * 0.34f);
        Paint.FontMetrics fm = textPaint.getFontMetrics();
        float textY = cy - (fm.ascent + fm.descent) / 2f;
        textPaint.setShadowLayer(18f, 0f, 0f, Color.parseColor("#38BDF8"));
        canvas.drawText("NEHA", cx, textY, textPaint);

        postInvalidateOnAnimation();
    }
}
