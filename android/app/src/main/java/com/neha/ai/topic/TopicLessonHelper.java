package com.neha.ai.topic;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native Android SQLite storage for TOPIC EXPLAIN (VIDEO) lessons, outlines, progress, and doubts.
 */
public class TopicLessonHelper extends SQLiteOpenHelper {

    private static final String DB_NAME = "neha_topics.db";
    private static final int DB_VERSION = 1;

    public TopicLessonHelper(Context context) {
        super(context, DB_NAME, null, DB_VERSION);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS lessons (" +
                "id TEXT PRIMARY KEY, " +
                "topic TEXT NOT NULL, " +
                "language TEXT NOT NULL, " +
                "level TEXT NOT NULL, " +
                "created_at INTEGER NOT NULL, " +
                "payload_json TEXT NOT NULL" +
                ")");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        onCreate(db);
    }

    public synchronized boolean saveLessonsJson(String lessonsJson) {
        if (lessonsJson == null || lessonsJson.trim().isEmpty()) return false;
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            JSONArray arr = new JSONArray(lessonsJson);
            db.delete("lessons", null, null);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject l = arr.optJSONObject(i);
                if (l == null) continue;
                ContentValues cv = new ContentValues();
                cv.put("id", l.optString("id", "topic_" + i));
                cv.put("topic", l.optString("topic", "Lesson"));
                cv.put("language", l.optString("language", "hi-IN"));
                cv.put("level", l.optString("level", "Beginner"));
                cv.put("created_at", l.optLong("createdAt", System.currentTimeMillis()));
                cv.put("payload_json", l.toString());
                db.insertWithOnConflict("lessons", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
            }
            db.setTransactionSuccessful();
            return true;
        } catch (Exception e) {
            return false;
        } finally {
            db.endTransaction();
        }
    }

    public synchronized String loadLessonsJson() {
        JSONArray out = new JSONArray();
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery(
                "SELECT payload_json FROM lessons ORDER BY created_at DESC LIMIT 30",
                null)) {
            while (c.moveToNext()) {
                out.put(new JSONObject(c.getString(0)));
            }
        } catch (Exception ignored) {
        }
        return out.toString();
    }
}
