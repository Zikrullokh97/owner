package com.edusphere.smartschool.data

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

data class MonitorSettings(
    val serverUrl: String = "https://edusphere-smart-school.onrender.com",
    val monitorNumber: Int = 1,
    val monitorName: String = "Монитор №1",
    val monitorLocation: String = "Борбордук холл",
    val pairingCode: String = "",
    val deviceName: String = android.os.Build.MODEL ?: "Android Device",
    val themeMode: String = "auto", // auto | light | dark
    val volume: Int = 85,
    val autoStartBoot: Boolean = true,
    val isPaired: Boolean = false,
    val lastSyncAt: String = "",
    val serverOffsetMs: Long = 0L
)

class OfflineDbHelper(context: Context) : SQLiteOpenHelper(context, DB_NAME, null, DB_VERSION) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS display_cache (
                cache_key TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS bell_log (
                exec_key TEXT PRIMARY KEY,
                fired_at INTEGER NOT NULL
            )
            """.trimIndent()
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        onCreate(db)
    }

    fun getSetting(key: String, default: String = ""): String {
        val db = readableDatabase
        db.rawQuery("SELECT value FROM settings WHERE key = ?", arrayOf(key)).use { cursor ->
            if (cursor.moveToFirst()) {
                return cursor.getString(0) ?: default
            }
        }
        return default
    }

    fun setSetting(key: String, value: String) {
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("key", key)
            put("value", value)
        }
        db.insertWithOnConflict("settings", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun loadSettings(): MonitorSettings {
        return MonitorSettings(
            serverUrl = getSetting("server_url", "https://edusphere-smart-school.onrender.com"),
            monitorNumber = getSetting("monitor_number", "1").toIntOrNull()?.coerceIn(1, 20) ?: 1,
            monitorName = getSetting("monitor_name", "Монитор №1"),
            monitorLocation = getSetting("monitor_location", "Борбордук холл"),
            pairingCode = getSetting("pairing_code", ""),
            deviceName = getSetting("device_name", android.os.Build.MODEL ?: "Android Device"),
            themeMode = getSetting("theme_mode", "auto"),
            volume = getSetting("volume", "85").toIntOrNull()?.coerceIn(0, 100) ?: 85,
            autoStartBoot = getSetting("auto_start_boot", "1") == "1",
            isPaired = getSetting("is_paired", "0") == "1",
            lastSyncAt = getSetting("last_sync_at", ""),
            serverOffsetMs = getSetting("server_offset_ms", "0").toLongOrNull() ?: 0L
        )
    }

    fun saveSettings(s: MonitorSettings) {
        setSetting("server_url", s.serverUrl.trim().trimEnd('/'))
        setSetting("monitor_number", s.monitorNumber.toString())
        setSetting("monitor_name", s.monitorName)
        setSetting("monitor_location", s.monitorLocation)
        setSetting("pairing_code", s.pairingCode)
        setSetting("device_name", s.deviceName)
        setSetting("theme_mode", s.themeMode)
        setSetting("volume", s.volume.toString())
        setSetting("auto_start_boot", if (s.autoStartBoot) "1" else "0")
        setSetting("is_paired", if (s.isPaired) "1" else "0")
        if (s.lastSyncAt.isNotEmpty()) setSetting("last_sync_at", s.lastSyncAt)
        setSetting("server_offset_ms", s.serverOffsetMs.toString())
    }

    fun saveDisplayCache(cacheKey: String, payloadJson: String) {
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("cache_key", cacheKey)
            put("payload_json", payloadJson)
            put("updated_at", System.currentTimeMillis())
        }
        db.insertWithOnConflict("display_cache", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun getDisplayCache(cacheKey: String): String? {
        val db = readableDatabase
        db.rawQuery("SELECT payload_json FROM display_cache WHERE cache_key = ?", arrayOf(cacheKey)).use { cursor ->
            if (cursor.moveToFirst()) {
                return cursor.getString(0)
            }
        }
        return null
    }

    fun hasBellFired(execKey: String): Boolean {
        val db = readableDatabase
        db.rawQuery("SELECT 1 FROM bell_log WHERE exec_key = ?", arrayOf(execKey)).use { cursor ->
            return cursor.moveToFirst()
        }
    }

    fun markBellFired(execKey: String) {
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("exec_key", execKey)
            put("fired_at", System.currentTimeMillis())
        }
        db.insertWithOnConflict("bell_log", null, cv, SQLiteDatabase.CONFLICT_IGNORE)
        // Keep last 500 bell logs
        db.execSQL("DELETE FROM bell_log WHERE exec_key NOT IN (SELECT exec_key FROM bell_log ORDER BY fired_at DESC LIMIT 500)")
    }

    companion object {
        private const val DB_NAME = "smartschool_offline.db"
        private const val DB_VERSION = 1
    }
}
