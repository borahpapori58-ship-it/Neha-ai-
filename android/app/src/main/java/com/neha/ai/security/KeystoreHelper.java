package com.neha.ai.security;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;

import java.io.IOException;
import java.security.GeneralSecurityException;

public class KeystoreHelper {

    private static final String PREFS_NAME = "neha_secure_store";
    private static final String KEY_GEMINI_API = "gemini_api_key";
    private static final String KEY_USER_NAME = "user_name";
    private static final String KEY_USER_GENDER = "user_gender";
    private static final String KEY_USER_CASTE = "user_caste";
    private static final String KEY_USER_AGE = "user_age";

    private final SharedPreferences securePrefs;

    public KeystoreHelper(Context context) throws GeneralSecurityException, IOException {
        MasterKey masterKey = new MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build();

        this.securePrefs = EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        );
    }

    public void saveGeminiApiKey(String apiKey) {
        securePrefs.edit().putString(KEY_GEMINI_API, apiKey.trim()).apply();
    }

    public String getGeminiApiKey() {
        return securePrefs.getString(KEY_GEMINI_API, "");
    }

    public void saveProfile(String name, String gender, String caste, String age) {
        securePrefs.edit()
                .putString(KEY_USER_NAME, name.trim())
                .putString(KEY_USER_GENDER, gender.trim())
                .putString(KEY_USER_CASTE, caste.trim())
                .putString(KEY_USER_AGE, age.trim())
                .apply();
    }

    public String getUserName() {
        return securePrefs.getString(KEY_USER_NAME, "");
    }

    public static void saveApiKey(Context ctx, String apiKey) throws GeneralSecurityException, IOException {
        new KeystoreHelper(ctx).saveGeminiApiKey(apiKey);
    }

    public static String readApiKey(Context ctx) {
        try {
            return new KeystoreHelper(ctx).getGeminiApiKey();
        } catch (Exception ignored) {
            return "";
        }
    }
}
