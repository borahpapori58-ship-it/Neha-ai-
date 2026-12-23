package com.neha.ai.system;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.hardware.camera2.CameraManager;
import android.net.Uri;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;

public class AppLauncherHelper {

    public static String findPackageByName(Context ctx, String spokenName) {
        if (spokenName == null || spokenName.trim().isEmpty()) return null;
        String target = spokenName.trim().toLowerCase(Locale.ROOT);
        PackageManager pm = ctx.getPackageManager();
        List<ApplicationInfo> apps = pm.getInstalledApplications(PackageManager.GET_META_DATA);
        String partialMatch = null;
        for (ApplicationInfo app : apps) {
            CharSequence labelSeq = pm.getApplicationLabel(app);
            if (labelSeq == null) continue;
            String label = labelSeq.toString().toLowerCase(Locale.ROOT);
            if (label.equals(target)) {
                return app.packageName;
            }
            if (partialMatch == null && label.contains(target)) {
                partialMatch = app.packageName;
            }
        }
        return partialMatch;
    }

    public static boolean launchAppByName(Context ctx, String spokenName) {
        String pkg = findPackageByName(ctx, spokenName);
        if (pkg == null) return false;
        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(pkg);
        if (launch == null) return false;
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(launch);
        return true;
    }

    public static boolean openPlayStore(Context ctx, String appName, boolean isUpdate) {
        if (appName == null || appName.trim().isEmpty()) return false;
        String trimmed = appName.trim();
        try {
            if (isUpdate) {
                String pkg = findPackageByName(ctx, trimmed);
                if (pkg != null) {
                    Intent details = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + pkg));
                    details.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(details);
                    return true;
                }
            }
            String encoded = URLEncoder.encode(trimmed, StandardCharsets.UTF_8.name());
            Intent market = new Intent(Intent.ACTION_VIEW, Uri.parse("market://search?q=" + encoded + "&c=apps"));
            market.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(market);
            return true;
        } catch (Exception ignored) {
            try {
                String encoded = URLEncoder.encode(trimmed, StandardCharsets.UTF_8.name());
                Intent web = new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/search?q=" + encoded + "&c=apps"));
                web.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(web);
                return true;
            } catch (Exception ignored2) {
                return false;
            }
        }
    }

    public static boolean promptUninstallApp(Context ctx, String appName) {
        String pkg = findPackageByName(ctx, appName);
        if (pkg == null) return false;
        try {
            Intent intent = new Intent(Intent.ACTION_DELETE, Uri.parse("package:" + pkg));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            return true;
        } catch (Exception ignored) {
            return false;
        }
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
}
