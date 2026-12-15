package com.edusphere.smartschool.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.edusphere.smartschool.data.OfflineDbHelper
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Calendar
import java.util.TimeZone

class BellScheduler(
    private val context: Context,
    private val db: OfflineDbHelper
) {
    private val handler = Handler(Looper.getMainLooper())
    private var mediaPlayer: MediaPlayer? = null
    private var stopRunnable: Runnable? = null
    private var currentKind: String? = null
    private val audioDir: File = File(context.filesDir, "audio").apply { mkdirs() }
    private val bishkekTz: TimeZone = TimeZone.getTimeZone("Asia/Bishkek")

    fun getAudioFile(kind: String): File = File(audioDir, "$kind.mp3")

    fun tick(payload: JSONObject?, serverNowMs: Long, monitorNumber: Int, volumePercent: Int) {
        if (payload == null) return
        val audioCfg = payload.optJSONObject("audioConfig") ?: return
        val shiftStatus = payload.optJSONObject("shiftStatus")
        if (shiftStatus != null && (shiftStatus.optBoolean("isHoliday") || shiftStatus.optBoolean("isWeekend"))) {
            return
        }

        val playbackDevice = audioCfg.optString("bellPlaybackDevice", "monitor1")
        val monitorObj = payload.optJSONObject("monitor")
        val isBellSpeaker = monitorObj?.optInt("is_bell_speaker", 1) ?: 1
        val shouldPlayOnThisDevice = when (playbackDevice) {
            "none", "server" -> false
            "all" -> isBellSpeaker == 1
            "monitor1" -> monitorNumber == 1
            "monitor2" -> monitorNumber == 2
            "monitor3" -> monitorNumber == 3
            else -> monitorNumber == 1
        }
        if (!shouldPlayOnThisDevice) return

        val cal = Calendar.getInstance(bishkekTz).apply { timeInMillis = serverNowMs }
        val year = cal.get(Calendar.YEAR)
        val month = cal.get(Calendar.MONTH) + 1
        val day = cal.get(Calendar.DAY_OF_MONTH)
        val hh = cal.get(Calendar.HOUR_OF_DAY)
        val mm = cal.get(Calendar.MINUTE)
        val ss = cal.get(Calendar.SECOND)
        val dateStr = String.format("%04d-%02d-%02d", year, month, day)
        val currentTotalSec = hh * 3600 + mm * 60 + ss

        val effectiveVol = ((volumePercent.coerceIn(0, 100)) / 100f)

        // 1. Morning Anthem (e.g. 07:55)
        if (audioCfg.optBoolean("anthemEnabled", true)) {
            val anthemTime = audioCfg.optString("anthemTime", "07:55")
            val anthemSec = parseTimeToSeconds(anthemTime)
            if (anthemSec != null && currentTotalSec in anthemSec..(anthemSec + 10)) {
                val key = "anthem:$dateStr:$anthemTime"
                if (!db.hasBellFired(key)) {
                    db.markBellFired(key)
                    playFile("anthem", effectiveVol, maxDurationMs = 180_000L)
                    return
                }
            }
        }

        if (!audioCfg.optBoolean("breakMusicEnabled", true)) return

        val schedules: JSONArray = payload.optJSONArray("bellSchedules") ?: return
        val activeShift = shiftStatus?.optInt("activeShift", 1) ?: 1

        // Stop entry music as soon as a lesson starts
        for (i in 0 until schedules.length()) {
            val item = schedules.optJSONObject(i) ?: continue
            if (item.optInt("enabled", 1) != 1) continue
            val shift = item.optInt("shift", 1)
            if (shift != activeShift) continue
            val startSec = parseTimeToSeconds(item.optString("start_time", "")) ?: continue
            if (currentTotalSec in startSec..(startSec + 4) && currentKind == "entry") {
                stopPlayback()
                break
            }
        }

        // Check exit (at end_time -> 60s) and entry (60s before start_time -> 60s)
        for (i in 0 until schedules.length()) {
            val item = schedules.optJSONObject(i) ?: continue
            if (item.optInt("enabled", 1) != 1) continue
            val shift = item.optInt("shift", 1)
            if (shift != activeShift) continue

            val endTime = item.optString("end_time", "")
            val startTime = item.optString("start_time", "")
            val endSec = parseTimeToSeconds(endTime)
            val startSec = parseTimeToSeconds(startTime)

            if (endSec != null && currentTotalSec in endSec..(endSec + 8)) {
                val key = "exit:$dateStr:$endTime"
                if (!db.hasBellFired(key)) {
                    db.markBellFired(key)
                    playFile("exit", effectiveVol, maxDurationMs = 60_000L)
                    return
                }
            }

            if (startSec != null) {
                val preStartSec = startSec - 60
                if (preStartSec >= 0 && currentTotalSec in preStartSec..(preStartSec + 8)) {
                    val key = "entry:$dateStr:$startTime"
                    if (!db.hasBellFired(key)) {
                        db.markBellFired(key)
                        playFile("entry", effectiveVol, maxDurationMs = 60_000L)
                        return
                    }
                }
            }
        }
    }

    private fun playFile(kind: String, volume: Float, maxDurationMs: Long) {
        val file = getAudioFile(kind)
        if (!file.exists() || file.length() == 0L) return
        stopPlayback()
        try {
            val mp = MediaPlayer()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                mp.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
            } else {
                @Suppress("DEPRECATION")
                mp.setAudioStreamType(AudioManager.STREAM_MUSIC)
            }
            mp.setDataSource(file.absolutePath)
            mp.setVolume(volume, volume)
            mp.setOnCompletionListener { stopPlayback() }
            mp.setOnErrorListener { _, _, _ ->
                stopPlayback()
                true
            }
            mp.prepare()
            mp.start()
            mediaPlayer = mp
            currentKind = kind

            val r = Runnable { stopPlayback() }
            stopRunnable = r
            handler.postDelayed(r, maxDurationMs)
        } catch (_: Exception) {
            stopPlayback()
        }
    }

    fun stopPlayback() {
        stopRunnable?.let { handler.removeCallbacks(it) }
        stopRunnable = null
        currentKind = null
        try {
            mediaPlayer?.let {
                if (it.isPlaying) it.stop()
                it.release()
            }
        } catch (_: Exception) {
        }
        mediaPlayer = null
    }

    private fun parseTimeToSeconds(hhmm: String): Int? {
        val parts = hhmm.trim().split(":")
        if (parts.size < 2) return null
        val h = parts[0].toIntOrNull() ?: return null
        val m = parts[1].toIntOrNull() ?: return null
        return h * 3600 + m * 60
    }
}
