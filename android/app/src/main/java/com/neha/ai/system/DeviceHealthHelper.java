package com.neha.ai.system;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;
import android.os.Environment;
import android.os.StatFs;

public class DeviceHealthHelper {

    public static String getBatterySummary(Context context) {
        Intent status = context.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (status == null) return "Battery unavailable";
        int level = status.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale = status.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
        int plugged = status.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
        int pct = scale > 0 ? Math.round((level * 100f) / scale) : -1;
        return pct + "% (" + (plugged > 0 ? "Charging" : "On battery") + ")";
    }

    public static String getAvailableRamSummary(Context context) {
        ActivityManager am = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
        if (am == null) return "RAM unavailable";
        ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
        am.getMemoryInfo(info);
        return (info.availMem / (1024 * 1024)) + " MB free / " + (info.totalMem / (1024 * 1024)) + " MB";
    }

    public static String getStorageSummary() {
        StatFs stat = new StatFs(Environment.getDataDirectory().getPath());
        long freeGb = stat.getAvailableBytes() / (1024L * 1024L * 1024L);
        long totalGb = stat.getTotalBytes() / (1024L * 1024L * 1024L);
        return freeGb + " GB free / " + totalGb + " GB";
    }
}
