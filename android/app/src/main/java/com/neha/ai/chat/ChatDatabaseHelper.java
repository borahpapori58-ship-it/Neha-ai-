package com.neha.ai.chat;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native Android SQLite persistence for dedicated NEHA CHAT threads & messages.
 * Keeps all conversations saved offline in app-private storage.
 */
public class ChatDatabaseHelper extends SQLiteOpenHelper {

    private static final String DB_NAME = "neha_chat.db";
    private static final int DB_VERSION = 1;

    public ChatDatabaseHelper(Context context) {
        super(context, DB_NAME, null, DB_VERSION);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS threads (" +
                "id TEXT PRIMARY KEY, " +
                "title TEXT NOT NULL, " +
                "model_selection TEXT NOT NULL, " +
                "created_at INTEGER NOT NULL, " +
                "updated_at INTEGER NOT NULL, " +
                "messages_json TEXT NOT NULL" +
                ")");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        onCreate(db);
    }

    public synchronized boolean saveThreadsJson(String threadsJson) {
        if (threadsJson == null || threadsJson.trim().isEmpty()) return false;
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            JSONArray arr = new JSONArray(threadsJson);
            db.delete("threads", null, null);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject t = arr.optJSONObject(i);
                if (t == null) continue;
                ContentValues cv = new ContentValues();
                cv.put("id", t.optString("id", "chat_" + i));
                cv.put("title", t.optString("title", "New Chat"));
                cv.put("model_selection", t.optString("modelSelection", "auto"));
                cv.put("created_at", t.optLong("createdAt", System.currentTimeMillis()));
                cv.put("updated_at", t.optLong("updatedAt", System.currentTimeMillis()));
                JSONArray msgs = t.optJSONArray("messages");
                cv.put("messages_json", msgs != null ? msgs.toString() : "[]");
                db.insertWithOnConflict("threads", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
            }
            db.setTransactionSuccessful();
            return true;
        } catch (Exception e) {
            return false;
        } finally {
            db.endTransaction();
        }
    }

    public synchronized String loadThreadsJson() {
        JSONArray out = new JSONArray();
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery(
                "SELECT id, title, model_selection, created_at, updated_at, messages_json FROM threads ORDER BY updated_at DESC",
                null)) {
            while (c.moveToNext()) {
                JSONObject obj = new JSONObject();
                obj.put("id", c.getString(0));
                obj.put("title", c.getString(1));
                obj.put("modelSelection", c.getString(2));
                obj.put("createdAt", c.getLong(3));
                obj.put("updatedAt", c.getLong(4));
                obj.put("messages", new JSONArray(c.getString(5)));
                out.put(obj);
            }
        } catch (Exception ignored) {
        }
        return out.toString();
    }
}
