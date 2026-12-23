package com.neha.ai.services;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.util.DisplayMetrics;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import com.neha.ai.system.WhatsAppAccessibilityController;

import java.util.List;
import java.util.Locale;

public class NehaAccessibilityService extends AccessibilityService {

    private static volatile NehaAccessibilityService instance;

    public static NehaAccessibilityService getInstance() {
        return instance;
    }

    public static boolean isEnabled() {
        return instance != null;
    }

    public static boolean performGestureAction(
            String gesture,
            float xPercent,
            float yPercent,
            String targetText
    ) {
        NehaAccessibilityService svc = instance;
        if (svc == null || gesture == null) return false;
        String g = gesture.trim().toLowerCase(Locale.ROOT);

        if ("back".equals(g)) {
            return svc.performGlobalAction(GLOBAL_ACTION_BACK);
        }
        if ("home".equals(g)) {
            return svc.performGlobalAction(GLOBAL_ACTION_HOME);
        }
        if ("click_text".equals(g)) {
            if (targetText == null || targetText.trim().isEmpty()) return false;
            AccessibilityNodeInfo root = svc.getRootInActiveWindow();
            if (root == null) return false;
            List<AccessibilityNodeInfo> nodes = root.findAccessibilityNodeInfosByText(targetText.trim());
            if (nodes != null) {
                for (AccessibilityNodeInfo node : nodes) {
                    AccessibilityNodeInfo current = node;
                    int depth = 0;
                    while (current != null && depth < 5) {
                        if (current.isClickable() && current.isEnabled()) {
                            return current.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                        }
                        current = current.getParent();
                        depth++;
                    }
                }
            }
            return false;
        }

        DisplayMetrics dm = svc.getResources().getDisplayMetrics();
        int width = Math.max(100, dm.widthPixels);
        int height = Math.max(100, dm.heightPixels);

        Path path = new Path();
        long durationMs = 240L;

        if ("tap".equals(g)) {
            float x = Math.max(1f, Math.min(width - 1f, width * Math.max(0f, Math.min(1f, xPercent))));
            float y = Math.max(1f, Math.min(height - 1f, height * Math.max(0f, Math.min(1f, yPercent))));
            path.moveTo(x, y);
            durationMs = 80L;
        } else if ("swipe_up".equals(g)) {
            path.moveTo(width * 0.5f, height * 0.72f);
            path.lineTo(width * 0.5f, height * 0.28f);
        } else if ("swipe_down".equals(g)) {
            path.moveTo(width * 0.5f, height * 0.28f);
            path.lineTo(width * 0.5f, height * 0.72f);
        } else if ("swipe_left".equals(g)) {
            path.moveTo(width * 0.80f, height * 0.5f);
            path.lineTo(width * 0.20f, height * 0.5f);
        } else if ("swipe_right".equals(g)) {
            path.moveTo(width * 0.20f, height * 0.5f);
            path.lineTo(width * 0.80f, height * 0.5f);
        } else {
            return false;
        }

        GestureDescription.Builder builder = new GestureDescription.Builder();
        builder.addStroke(new GestureDescription.StrokeDescription(path, 0, durationMs));
        return svc.dispatchGesture(builder.build(), null, null);
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event != null && "com.whatsapp".equals(String.valueOf(event.getPackageName()))) {
            WhatsAppAccessibilityController.onWhatsAppWindowUpdated(getRootInActiveWindow());
        }
    }

    @Override
    public void onInterrupt() {
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        instance = null;
    }
}
