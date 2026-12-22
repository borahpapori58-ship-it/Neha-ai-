package com.neha.ai.system;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.hardware.camera2.CameraManager;
import android.net.Uri;
import java.util.List;

public class AppLauncherHelper {

    public static boolean launchAppByName(Context ctx, String spokenName) {
        String target = spokenName.trim().toLowerCase();
        PackageManager pm = ctx.getPackageManager();
        List<ApplicationInfo> apps = pm.getInstalledApplications(PackageManager.GET_META_DATA);
        for (ApplicationInfo app : apps) {
            CharSequence label = pm.getApplicationLabel(app);
            if (label != null && label.toString().toLowerCase().contains(target)) {
                Intent launch = pm.getLaunchIntentForPackage(app.packageName);
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(launch);
                    return true;
                }
            }
        }
        return false;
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
