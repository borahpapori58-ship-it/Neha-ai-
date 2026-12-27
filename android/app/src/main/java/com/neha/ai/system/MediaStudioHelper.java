package com.neha.ai.system;

import android.app.ActivityManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.StatFs;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Locale;

/**
 * Additive native helpers for NEHA AI Media Studio:
 * - saveMediaToGallery: saves image/video bytes via MediaStore (scoped storage safe)
 * - shareMediaFile: shares exported media through Android's FileProvider share sheet
 * - getDeviceSpecsJson: reports honest device RAM, storage, CPU ABI, and OS version
 */
public final class MediaStudioHelper {

    private static final String SHARE_DIR = "media_share";

    private MediaStudioHelper() {
    }

    private static String normalizeMime(String mimeType) {
        if (mimeType == null || mimeType.trim().isEmpty()) {
            return "image/png";
        }
        return mimeType.trim().toLowerCase(Locale.ROOT);
    }

    private static String extensionForMime(String mime) {
        if (mime.contains("jpeg") || mime.contains("jpg")) return ".jpg";
        if (mime.contains("webp")) return ".webp";
        if (mime.contains("gif")) return ".gif";
        if (mime.contains("webm")) return ".webm";
        if (mime.contains("mp4")) return ".mp4";
        return ".png";
    }

    private static String sanitizeFilename(String raw, String fallbackExt) {
        String base = (raw == null || raw.trim().isEmpty())
                ? "neha_media_" + System.currentTimeMillis()
                : raw.trim().replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!base.contains(".")) {
            base = base + fallbackExt;
        }
        return base;
    }

    public static boolean saveMediaToGallery(Context context, String base64Data, String mimeType, String filename) {
        if (context == null || base64Data == null || base64Data.trim().isEmpty()) {
            return false;
        }
        try {
            String mime = normalizeMime(mimeType);
            boolean isVideo = mime.startsWith("video/");
            String ext = extensionForMime(mime);
            String cleanName = sanitizeFilename(filename, ext);
            byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
            if (bytes == null || bytes.length == 0) {
                return false;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = context.getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, cleanName);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                values.put(
                        MediaStore.MediaColumns.RELATIVE_PATH,
                        isVideo ? Environment.DIRECTORY_MOVIES + "/NEHA AI"
                                : Environment.DIRECTORY_PICTURES + "/NEHA AI"
                );
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);

                Uri collection = isVideo
                        ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                        : MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                Uri itemUri = resolver.insert(collection, values);
                if (itemUri == null) return false;

                try (OutputStream out = resolver.openOutputStream(itemUri)) {
                    if (out == null) return false;
                    out.write(bytes);
                    out.flush();
                }

                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(itemUri, done, null, null);
                return true;
            } else {
                File baseDir = context.getExternalFilesDir(
                        isVideo ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES
                );
                if (baseDir == null) baseDir = context.getCacheDir();
                File outDir = new File(baseDir, "NEHA AI");
                if (!outDir.exists() && !outDir.mkdirs()) {
                    return false;
                }
                File outFile = new File(outDir, cleanName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }
                return true;
            }
        } catch (Exception e) {
            return false;
        }
    }

    public static boolean shareMediaFile(Context context, String base64Data, String mimeType, String title) {
        if (context == null || base64Data == null || base64Data.trim().isEmpty()) {
            return false;
        }
        try {
            String mime = normalizeMime(mimeType);
            String ext = extensionForMime(mime);
            byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
            if (bytes == null || bytes.length == 0) {
                return false;
            }

            File shareDir = new File(context.getCacheDir(), SHARE_DIR);
            if (!shareDir.exists() && !shareDir.mkdirs()) {
                return false;
            }
            // Clean up old temp share files older than 1 hour
            File[] oldFiles = shareDir.listFiles();
            if (oldFiles != null) {
                long cutoff = System.currentTimeMillis() - 3600_000L;
                for (File f : oldFiles) {
                    if (f != null && f.lastModified() < cutoff) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }

            String name = sanitizeFilename(title, ext);
            File target = new File(shareDir, name);
            try (FileOutputStream fos = new FileOutputStream(target)) {
                fos.write(bytes);
                fos.flush();
            }

            Uri contentUri = FileProvider.getUriForFile(
                    context,
                    context.getPackageName() + ".fileprovider",
                    target
            );

            Intent shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType(mime);
            shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
            if (title != null && !title.trim().isEmpty()) {
                shareIntent.putExtra(Intent.EXTRA_TEXT, title.trim());
            }
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(shareIntent, "Share from NEHA AI");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(chooser);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    public static String getDeviceSpecsJson(Context context) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("model", Build.MODEL != null ? Build.MODEL : "Unknown");
            obj.put("manufacturer", Build.MANUFACTURER != null ? Build.MANUFACTURER : "Unknown");
            obj.put("androidVersion", Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE : "");
            obj.put("sdkInt", Build.VERSION.SDK_INT);
            String abi = (Build.SUPPORTED_ABIS != null && Build.SUPPORTED_ABIS.length > 0)
                    ? Build.SUPPORTED_ABIS[0] : "unknown";
            obj.put("cpuAbi", abi);
            obj.put("cpuCores", Runtime.getRuntime().availableProcessors());

            if (context != null) {
                ActivityManager am = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
                if (am != null) {
                    ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                    am.getMemoryInfo(mi);
                    obj.put("totalRamMb", Math.round(mi.totalMem / (1024.0 * 1024.0)));
                    obj.put("availRamMb", Math.round(mi.availMem / (1024.0 * 1024.0)));
                }
                File dataDir = Environment.getDataDirectory();
                if (dataDir != null) {
                    StatFs stat = new StatFs(dataDir.getPath());
                    double gb = 1024.0 * 1024.0 * 1024.0;
                    obj.put("totalStorageGb", Math.round((stat.getTotalBytes() / gb) * 10.0) / 10.0);
                    obj.put("availStorageGb", Math.round((stat.getAvailableBytes() / gb) * 10.0) / 10.0);
                }
            }
        } catch (Exception ignored) {
        }
        return obj.toString();
    }
}
