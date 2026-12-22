package com.neha.ai.services;

import android.accessibilityservice.AccessibilityService;
import android.view.accessibility.AccessibilityEvent;
import com.neha.ai.system.WhatsAppAccessibilityController;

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
