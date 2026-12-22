package com.neha.ai.system;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.accessibility.AccessibilityNodeInfo;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;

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
}
