package com.edusphere.smartschool.ui

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.edusphere.smartschool.BuildConfig
import com.edusphere.smartschool.audio.BellScheduler
import com.edusphere.smartschool.data.ApiClient
import com.edusphere.smartschool.data.MonitorSettings
import com.edusphere.smartschool.data.OfflineDbHelper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.TimeZone

class DisplayActivity : AppCompatActivity() {

    private lateinit var db: OfflineDbHelper
    private lateinit var bellScheduler: BellScheduler
    private lateinit var settings: MonitorSettings
    private var wakeLock: PowerManager.WakeLock? = null
    private var isLiteMode: Boolean = false

    private var payload: JSONObject? = null
    private var serverOffsetMs: Long = 0L
    private var isOnline: Boolean = false
    private var currentPageIdx: Int = 0
    private var lastPageSwitchMs: Long = System.currentTimeMillis()
    private var lastRenderedRenderKey: String = ""
    private var syncFailureCount: Int = 0
    private var nextSyncAtMs: Long = 0L
    private var lastHeartbeatMs: Long = 0L

    private val bishkekTz: TimeZone = TimeZone.getTimeZone("Asia/Bishkek")
    private val mainHandler = Handler(Looper.getMainLooper())

    // Persistent header/footer views updated every second without re-rendering table
    private lateinit var rootLayout: LinearLayout
    private lateinit var headerLayout: LinearLayout
    private lateinit var schoolTitleView: TextView
    private lateinit var metaView: TextView
    private lateinit var statusPillView: TextView
    private lateinit var countdownView: TextView
    private lateinit var clockView: TextView
    private lateinit var dateView: TextView
    private lateinit var connBadgeView: TextView
    private lateinit var timerProgressBar: ProgressBar
    private lateinit var tableContainer: LinearLayout
    private lateinit var footerLayout: LinearLayout
    private lateinit var pageIndicatorView: TextView
    private lateinit var announcementView: TextView
    private lateinit var syncInfoView: TextView

    private val tickRunnable = object : Runnable {
        override fun run() {
            onSecondTick()
            mainHandler.postDelayed(this, 1000L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        db = OfflineDbHelper(this)
        settings = db.loadSettings()
        serverOffsetMs = settings.serverOffsetMs
        bellScheduler = BellScheduler(this, db)

        isLiteMode = detectLiteMode()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        acquireWakeLock()
        enterFullscreen()

        if (!settings.isPaired && db.getDisplayCache("latest_${settings.monitorNumber}") == null) {
            startActivity(Intent(this, SetupActivity::class.java))
            finish()
            return
        }

        buildSkeletonUi()

        // Load cached data immediately (offline-first, never block on black screen)
        val cached = db.getDisplayCache("latest_${settings.monitorNumber}")
        if (cached != null) {
            try {
                payload = JSONObject(cached)
            } catch (_: Exception) {
            }
        }
        renderFullDisplay()
        triggerSync(force = true)
    }

    override fun onResume() {
        super.onResume()
        settings = db.loadSettings()
        enterFullscreen()
        mainHandler.removeCallbacks(tickRunnable)
        mainHandler.post(tickRunnable)
    }

    override fun onPause() {
        super.onPause()
        mainHandler.removeCallbacks(tickRunnable)
    }

    override fun onDestroy() {
        super.onDestroy()
        mainHandler.removeCallbacks(tickRunnable)
        bellScheduler.stopPlayback()
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        when (keyCode) {
            KeyEvent.KEYCODE_DPAD_RIGHT -> {
                stepPage(1)
                return true
            }
            KeyEvent.KEYCODE_DPAD_LEFT -> {
                stepPage(-1)
                return true
            }
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_MENU -> {
                startActivity(Intent(this, SetupActivity::class.java))
                return true
            }
        }
        return super.onKeyDown(keyCode, event)
    }

    private fun detectLiteMode(): Boolean {
        if (BuildConfig.IS_LITE_FLAVOR) return true
        val am = getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        if (am != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT && am.isLowRamDevice) return true
            val memInfo = ActivityManager.MemoryInfo()
            am.getMemoryInfo(memInfo)
            val totalMb = memInfo.totalMem / (1024L * 1024L)
            if (totalMb in 1..1535) return true
        }
        return false
    }

    private fun acquireWakeLock() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SmartSchool::DisplayWakeLock")
            wakeLock?.acquire(10 * 60 * 60 * 1000L) // 10 hours
        } catch (_: Exception) {
        }
    }

    @Suppress("DEPRECATION")
    private fun enterFullscreen() {
        window.decorView.systemUiVisibility = (
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_FULLSCREEN
            )
    }

    private fun isDarkTheme(): Boolean {
        val mode = settings.themeMode
        if (mode == "dark") return true
        if (mode == "light") return false
        val nightFlags = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        if (nightFlags == Configuration.UI_MODE_NIGHT_YES) return true
        val cal = Calendar.getInstance(bishkekTz).apply { timeInMillis = System.currentTimeMillis() + serverOffsetMs }
        val h = cal.get(Calendar.HOUR_OF_DAY)
        return h >= 18 || h < 7
    }

    private fun buildSkeletonUi() {
        rootLayout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setPadding(dp(12), dp(8), dp(12), dp(8))
        }

        // Header
        headerLayout = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(8), dp(12), dp(8))
        }

        val leftHeader = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.35f)
        }
        schoolTitleView = TextView(this).apply {
            text = "Гафур Гулям атындагы жалпы орто билим берүү мектеби"
            setTypeface(null, Typeface.BOLD)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
        }
        metaView = TextView(this).apply {
            text = "Монитор №${settings.monitorNumber}"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(0, dp(2), 0, 0)
        }
        leftHeader.addView(schoolTitleView)
        leftHeader.addView(metaView)

        val centerHeader = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.0f)
        }
        statusPillView = TextView(this).apply {
            text = "Сабак жүрүп жатат"
            setTypeface(null, Typeface.BOLD)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            gravity = Gravity.CENTER
            setPadding(dp(10), dp(4), dp(10), dp(4))
        }
        countdownView = TextView(this).apply {
            text = "--:--"
            setTypeface(null, Typeface.BOLD)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
            gravity = Gravity.CENTER
        }
        centerHeader.addView(statusPillView)
        centerHeader.addView(countdownView)

        val rightHeader = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.END
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 0.9f)
        }
        clockView = TextView(this).apply {
            text = "00:00:00"
            setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f)
            gravity = Gravity.END
        }
        val subRight = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END or Gravity.CENTER_VERTICAL
        }
        dateView = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            setPadding(0, 0, dp(8), 0)
        }
        connBadgeView = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            setTypeface(null, Typeface.BOLD)
            setPadding(dp(8), dp(2), dp(8), dp(2))
            isClickable = true
            isFocusable = true
            setOnClickListener { startActivity(Intent(this@DisplayActivity, SetupActivity::class.java)) }
        }
        subRight.addView(dateView)
        subRight.addView(connBadgeView)
        rightHeader.addView(clockView)
        rightHeader.addView(subRight)

        headerLayout.addView(leftHeader)
        headerLayout.addView(centerHeader)
        headerLayout.addView(rightHeader)

        timerProgressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 1000
            progress = 0
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(4)).apply {
                topMargin = dp(4)
                bottomMargin = dp(6)
            }
        }

        tableContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1.0f
            )
        }

        footerLayout = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(8), dp(6), dp(8), dp(4))
        }
        pageIndicatorView = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTypeface(null, Typeface.BOLD)
            setPadding(dp(10), dp(4), dp(10), dp(4))
            isClickable = true
            isFocusable = true
            setOnClickListener { stepPage(1) }
        }
        announcementView = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.0f).apply {
                leftMargin = dp(12)
                rightMargin = dp(12)
            }
            maxLines = 1
        }
        syncInfoView = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            isClickable = true
            isFocusable = true
            setOnClickListener { startActivity(Intent(this@DisplayActivity, SetupActivity::class.java)) }
        }
        footerLayout.addView(pageIndicatorView)
        footerLayout.addView(announcementView)
        footerLayout.addView(syncInfoView)

        rootLayout.addView(headerLayout)
        rootLayout.addView(timerProgressBar)
        rootLayout.addView(tableContainer)
        rootLayout.addView(footerLayout)
        setContentView(rootLayout)
    }

    private fun onSecondTick() {
        val nowMs = System.currentTimeMillis() + serverOffsetMs
        val cal = Calendar.getInstance(bishkekTz).apply { timeInMillis = nowMs }
        val hh = cal.get(Calendar.HOUR_OF_DAY)
        val mm = cal.get(Calendar.MINUTE)
        val ss = cal.get(Calendar.SECOND)

        clockView.text = String.format("%02d:%02d:%02d", hh, mm, ss)
        dateView.text = String.format(
            "%04d-%02d-%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH)
        )

        // Update bell scheduler
        bellScheduler.tick(payload, nowMs, settings.monitorNumber, settings.volume)

        // Compute current lesson/break status locally using Asia/Bishkek time & bellSchedules
        val timeInfo = computeLocalTiming(cal)
        statusPillView.text = timeInfo.statusText
        countdownView.text = timeInfo.countdownText
        timerProgressBar.progress = timeInfo.progressPermille

        // Re-render table only when lesson/break/shift or page changes
        val pages = payload?.optJSONArray("gradePages")
        val pageCount = pages?.length() ?: 0
        val intervalMs = ((payload?.optJSONObject("monitor")?.optInt("page_interval_sec", 8) ?: 8).coerceIn(4, 60)) * 1000L
        if (pageCount > 1 && System.currentTimeMillis() - lastPageSwitchMs >= intervalMs) {
            currentPageIdx = (currentPageIdx + 1) % pageCount
            lastPageSwitchMs = System.currentTimeMillis()
        }

        val renderKey = "${timeInfo.activeShift}:${timeInfo.currentLesson}:${timeInfo.inBreak}:$currentPageIdx:$isOnline:${isDarkTheme()}"
        if (renderKey != lastRenderedRenderKey) {
            lastRenderedRenderKey = renderKey
            renderFullDisplay(timeInfo)
        }

        // Background sync every 30s (with backoff)
        val nowReal = System.currentTimeMillis()
        if (nowReal >= nextSyncAtMs) {
            triggerSync(force = false)
        }
        if (nowReal - lastHeartbeatMs >= 60_000L) {
            lastHeartbeatMs = nowReal
            sendHeartbeatAsync()
        }
    }

    private data class TimingInfo(
        val activeShift: Int,
        val currentLesson: Int?,
        val nextLesson: Int?,
        val inBreak: Boolean,
        val statusText: String,
        val countdownText: String,
        val progressPermille: Int
    )

    private fun computeLocalTiming(cal: Calendar): TimingInfo {
        val shiftStatus = payload?.optJSONObject("shiftStatus")
        val isWeekend = cal.get(Calendar.DAY_OF_WEEK) == Calendar.SATURDAY || cal.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY
        val isHoliday = shiftStatus?.optBoolean("isHoliday", false) == true

        val switchTime = payload?.optString("shiftSwitchTime", "13:00") ?: "13:00"
        val switchMin = parseMinutes(switchTime) ?: (13 * 60)
        val nowSec = cal.get(Calendar.HOUR_OF_DAY) * 3600 + cal.get(Calendar.MINUTE) * 60 + cal.get(Calendar.SECOND)
        val activeShift = if (nowSec >= switchMin * 60) 2 else 1

        if (isWeekend || isHoliday) {
            return TimingInfo(
                activeShift = activeShift,
                currentLesson = null,
                nextLesson = null,
                inBreak = false,
                statusText = if (isHoliday) "Майрам күнү" else "Дем алыш күнү",
                countdownText = "—",
                progressPermille = 0
            )
        }

        val bells = payload?.optJSONArray("bellSchedules")
        val shiftPeriods = mutableListOf<Triple<Int, Int, Int>>() // lessonNum, startSec, endSec
        if (bells != null) {
            for (i in 0 until bells.length()) {
                val b = bells.optJSONObject(i) ?: continue
                if (b.optInt("shift", 1) != activeShift) continue
                if (b.optInt("enabled", 1) != 1) continue
                val ln = b.optInt("lesson_number", 0)
                val sMin = parseMinutes(b.optString("start_time", "")) ?: continue
                val eMin = parseMinutes(b.optString("end_time", "")) ?: continue
                shiftPeriods.add(Triple(ln, sMin * 60, eMin * 60))
            }
        }
        shiftPeriods.sortBy { it.first }

        if (shiftPeriods.isEmpty()) {
            return TimingInfo(activeShift, null, null, false, "${activeShift}-смена", "—", 0)
        }

        val firstStart = shiftPeriods.first().second
        val lastEnd = shiftPeriods.last().third

        if (nowSec < firstStart) {
            val rem = firstStart - nowSec
            return TimingInfo(
                activeShift = activeShift,
                currentLesson = null,
                nextLesson = shiftPeriods.first().first,
                inBreak = false,
                statusText = "Сабактар баштала элек",
                countdownText = formatSec(rem),
                progressPermille = 0
            )
        }

        if (nowSec >= lastEnd) {
            return TimingInfo(
                activeShift = activeShift,
                currentLesson = null,
                nextLesson = null,
                inBreak = false,
                statusText = "Бүгүнкү сабактар аяктады",
                countdownText = "00:00",
                progressPermille = 1000
            )
        }

        for (idx in shiftPeriods.indices) {
            val (ln, s, e) = shiftPeriods[idx]
            if (nowSec in s until e) {
                val rem = e - nowSec
                val total = (e - s).coerceAtLeast(1)
                val permille = (((nowSec - s) * 1000L) / total).toInt().coerceIn(0, 1000)
                val nextLn = shiftPeriods.getOrNull(idx + 1)?.first
                return TimingInfo(
                    activeShift = activeShift,
                    currentLesson = ln,
                    nextLesson = nextLn,
                    inBreak = false,
                    statusText = "Сабак жүрүп жатат • $ln-сабак",
                    countdownText = formatSec(rem),
                    progressPermille = permille
                )
            }
            val next = shiftPeriods.getOrNull(idx + 1)
            if (next != null && nowSec in e until next.second) {
                val rem = next.second - nowSec
                val total = (next.second - e).coerceAtLeast(1)
                val permille = (((nowSec - e) * 1000L) / total).toInt().coerceIn(0, 1000)
                val label = if (rem <= 60) "Сабакка кириңиздер!" else "ТАНАПИС"
                return TimingInfo(
                    activeShift = activeShift,
                    currentLesson = null,
                    nextLesson = next.first,
                    inBreak = true,
                    statusText = label,
                    countdownText = formatSec(rem),
                    progressPermille = permille
                )
            }
        }

        return TimingInfo(activeShift, null, null, false, "${activeShift}-смена", "—", 0)
    }

    private fun renderFullDisplay(timing: TimingInfo? = null) {
        val dark = isDarkTheme()
        val bg = Color.parseColor(if (dark) "#0B1120" else "#F1F5F9")
        val surface = Color.parseColor(if (dark) "#151F32" else "#FFFFFF")
        val textPrimary = Color.parseColor(if (dark) "#F8FAFC" else "#0F172A")
        val textSecondary = Color.parseColor(if (dark) "#94A3B8" else "#64748B")

        rootLayout.setBackgroundColor(bg)
        applyRoundedBg(headerLayout, surface, dp(14), Color.parseColor(if (dark) "#1E293B" else "#CBD5E1"))
        schoolTitleView.setTextColor(textPrimary)
        metaView.setTextColor(textSecondary)
        clockView.setTextColor(textPrimary)
        dateView.setTextColor(textSecondary)
        pageIndicatorView.setTextColor(textPrimary)
        announcementView.setTextColor(textSecondary)
        syncInfoView.setTextColor(textSecondary)

        if (isOnline) {
            connBadgeView.text = "Түз байланыш"
            connBadgeView.setTextColor(Color.parseColor("#10B981"))
            applyRoundedBg(connBadgeView, Color.parseColor(if (dark) "#064E3B" else "#DCFCE7"), dp(8), null)
        } else {
            connBadgeView.text = "Оффлайн кэш"
            connBadgeView.setTextColor(Color.parseColor("#F59E0B"))
            applyRoundedBg(connBadgeView, Color.parseColor(if (dark) "#451A03" else "#FEF3C7"), dp(8), null)
        }

        val t = timing ?: computeLocalTiming(Calendar.getInstance(bishkekTz).apply { timeInMillis = System.currentTimeMillis() + serverOffsetMs })
        if (t.inBreak) {
            statusPillView.setTextColor(Color.parseColor(if (dark) "#FCD34D" else "#B45309"))
            applyRoundedBg(statusPillView, Color.parseColor(if (dark) "#451A03" else "#FEF3C7"), dp(8), null)
            countdownView.setTextColor(Color.parseColor(if (dark) "#FBBF24" else "#D97706"))
        } else if (t.currentLesson != null) {
            statusPillView.setTextColor(Color.parseColor(if (dark) "#86EFAC" else "#15803D"))
            applyRoundedBg(statusPillView, Color.parseColor(if (dark) "#14553E" else "#DCFCE7"), dp(8), null)
            countdownView.setTextColor(Color.parseColor(if (dark) "#4ADE80" else "#16A34A"))
        } else {
            statusPillView.setTextColor(textSecondary)
            applyRoundedBg(statusPillView, surface, dp(8), null)
            countdownView.setTextColor(textPrimary)
        }

        val p = payload
        if (p == null) {
            tableContainer.removeAllViews()
            val empty = TextView(this).apply {
                text = "Маалымат жүктөлүүдө же серверге туташуу күтүлүүдө..."
                setTextColor(textSecondary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.MATCH_PARENT
                )
            }
            tableContainer.addView(empty)
            return
        }

        val monitorObj = p.optJSONObject("monitor")
        val monName = monitorObj?.optString("name", settings.monitorName) ?: settings.monitorName
        val pages = p.optJSONArray("gradePages") ?: JSONArray()
        if (currentPageIdx >= pages.length()) currentPageIdx = 0
        val currentPage = pages.optJSONObject(currentPageIdx)
        val groupLabel = currentPage?.optString("groupLabel", "") ?: ""

        val dayNames = arrayOf("", "Дүйшөмбү", "Шейшемби", "Шаршемби", "Бейшемби", "Жума", "Ишемби", "Жекшемби")
        val dow = p.optInt("dayOfWeek", 1).coerceIn(1, 7)
        metaView.text = "№${settings.monitorNumber} ($monName) • ${t.activeShift}-смена • ${dayNames[dow]} • $groupLabel"
        pageIndicatorView.text = if (pages.length() > 0) "${currentPageIdx + 1} / ${pages.length()}" else "0 / 0"

        val anns = p.optJSONArray("announcements")
        val annText = if (anns != null && anns.length() > 0) {
            val a0 = anns.optJSONObject(0)
            "${a0?.optString("title", "")}: ${a0?.optString("message", "")}"
        } else {
            "Гафур Гулям атындагы мектеп — Smart Display"
        }
        announcementView.text = annText
        syncInfoView.text = if (settings.lastSyncAt.isNotEmpty()) "Жаңыртылды: ${settings.lastSyncAt} • ⚙" else "⚙ Жөндөөлөр"

        renderTimetableGrid(p, currentPage, t, dark, surface, textPrimary, textSecondary)
    }

    private fun renderTimetableGrid(
        p: JSONObject,
        page: JSONObject?,
        t: TimingInfo,
        dark: Boolean,
        surface: Int,
        textPrimary: Int,
        textSecondary: Int
    ) {
        tableContainer.removeAllViews()
        val pageClasses = page?.optJSONArray("classes") ?: JSONArray()
        if (pageClasses.length() == 0) {
            val msg = TextView(this).apply {
                text = "Бул сменада азырынча сабактар жок"
                setTextColor(textSecondary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.MATCH_PARENT
                )
            }
            tableContainer.addView(msg)
            return
        }

        // Build entry lookup: class_id -> lesson_number -> JSONObject
        val entriesArr = p.optJSONArray("entries") ?: JSONArray()
        val entryMap = HashMap<String, JSONObject>()
        for (i in 0 until entriesArr.length()) {
            val e = entriesArr.optJSONObject(i) ?: continue
            val key = "${e.optInt("class_id")}_${e.optInt("lesson_number")}"
            entryMap[key] = e
        }

        // Bell time lookup for active shift
        val periodTimes = HashMap<Int, String>()
        val bells = p.optJSONArray("bellSchedules") ?: JSONArray()
        for (i in 0 until bells.length()) {
            val b = bells.optJSONObject(i) ?: continue
            if (b.optInt("shift", 1) == t.activeShift) {
                periodTimes[b.optInt("lesson_number")] = "${b.optString("start_time")}–${b.optString("end_time")}"
            }
        }

        val dm = resources.displayMetrics
        val widthDp = dm.widthPixels / dm.density
        val heightDp = dm.heightPixels / dm.density
        val isPortraitPhone = heightDp > widthDp && widthDp < 640f

        if (isPortraitPhone) {
            renderPortraitCards(pageClasses, entryMap, periodTimes, t, dark, surface, textPrimary, textSecondary)
            return
        }

        // Dynamic font scaling based on screen size & row count (never clip!)
        val rowCount = pageClasses.length()
        val baseSubjectSp = when {
            widthDp >= 1200f && rowCount <= 3 -> 19f
            widthDp >= 1200f && rowCount <= 5 -> 16f
            widthDp >= 900f && rowCount <= 4 -> 15f
            rowCount <= 4 -> 13.5f
            else -> 12f
        }
        val teacherSp = (baseSubjectSp - 3f).coerceAtLeast(10f)
        val classSp = (baseSubjectSp + 3f).coerceAtLeast(15f)

        // Column header row
        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
        }
        headerRow.addView(makeHeaderCell("Класс", "", 0.65f, false, false, dark, surface, textPrimary, textSecondary))
        for (ln in 1..6) {
            val isAct = t.currentLesson == ln
            val isNxt = t.nextLesson == ln && t.currentLesson != ln
            headerRow.addView(
                makeHeaderCell(
                    "$ln-Сабак",
                    periodTimes[ln] ?: "",
                    1.0f,
                    isAct,
                    isNxt,
                    dark,
                    surface,
                    textPrimary,
                    textSecondary
                )
            )
        }
        tableContainer.addView(headerRow)

        // Class rows
        for (r in 0 until rowCount) {
            val cls = pageClasses.optJSONObject(r) ?: continue
            val classId = cls.optInt("id")
            val className = cls.optString("name", "")

            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    0,
                    1.0f
                ).apply { topMargin = dp(5) }
            }

            // Class name cell
            val clsCell = TextView(this).apply {
                text = className
                setTypeface(null, Typeface.BOLD)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, classSp)
                setTextColor(textPrimary)
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 0.65f).apply {
                    rightMargin = dp(5)
                }
                applyRoundedBg(this, surface, dp(10), Color.parseColor(if (dark) "#1E293B" else "#CBD5E1"))
            }
            row.addView(clsCell)

            for (ln in 1..6) {
                val entry = entryMap["${classId}_${ln}"]
                val isAct = t.currentLesson == ln
                val isNxt = t.nextLesson == ln && t.currentLesson != ln
                val isDone = t.currentLesson != null && ln < t.currentLesson
                row.addView(
                    makeLessonCell(
                        entry = entry,
                        isAct = isAct,
                        isNxt = isNxt,
                        isDone = isDone,
                        dark = dark,
                        surface = surface,
                        textPrimary = textPrimary,
                        textSecondary = textSecondary,
                        subjectSp = baseSubjectSp,
                        teacherSp = teacherSp
                    )
                )
            }
            tableContainer.addView(row)
        }
    }

    private fun renderPortraitCards(
        pageClasses: JSONArray,
        entryMap: HashMap<String, JSONObject>,
        periodTimes: HashMap<Int, String>,
        t: TimingInfo,
        dark: Boolean,
        surface: Int,
        textPrimary: Int,
        textSecondary: Int
    ) {
        val scroll = ScrollView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.MATCH_PARENT
            )
        }
        val list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        for (r in 0 until pageClasses.length()) {
            val cls = pageClasses.optJSONObject(r) ?: continue
            val classId = cls.optInt("id")
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(12), dp(10), dp(12), dp(10))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = dp(8) }
                applyRoundedBg(this, surface, dp(12), Color.parseColor(if (dark) "#1E293B" else "#CBD5E1"))
            }
            val clsTitle = TextView(this).apply {
                text = "${cls.optString("name")} классы"
                setTypeface(null, Typeface.BOLD)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
                setTextColor(textPrimary)
                setPadding(0, 0, 0, dp(6))
            }
            card.addView(clsTitle)
            for (ln in 1..6) {
                val e = entryMap["${classId}_${ln}"] ?: continue
                val subj = formatSubjectText(e)
                val line = TextView(this).apply {
                    text = "$ln. ${periodTimes[ln] ?: ""} — $subj"
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                    val color = when {
                        t.currentLesson == ln -> Color.parseColor("#10B981")
                        t.nextLesson == ln -> Color.parseColor("#3B82F6")
                        else -> textSecondary
                    }
                    setTextColor(color)
                    setPadding(0, dp(2), 0, dp(2))
                }
                card.addView(line)
            }
            list.addView(card)
        }
        scroll.addView(list)
        tableContainer.addView(scroll)
    }

    private fun makeHeaderCell(
        title: String,
        timeText: String,
        weight: Float,
        isAct: Boolean,
        isNxt: Boolean,
        dark: Boolean,
        surface: Int,
        textPrimary: Int,
        textSecondary: Int
    ): View {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(4), dp(6), dp(4), dp(6))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, weight).apply {
                rightMargin = dp(5)
            }
        }
        val bg = when {
            isAct -> Color.parseColor(if (dark) "#14553E" else "#DCFCE7")
            isNxt -> Color.parseColor(if (dark) "#1E3A5F" else "#DBEAFE")
            else -> surface
        }
        val border = when {
            isAct -> Color.parseColor(if (dark) "#4ADE80" else "#22C55E")
            isNxt -> Color.parseColor("#3B82F6")
            else -> Color.parseColor(if (dark) "#1E293B" else "#CBD5E1")
        }
        applyRoundedBg(box, bg, dp(10), border)

        val tvTitle = TextView(this).apply {
            text = if (isAct) "● $title" else title
            setTypeface(null, Typeface.BOLD)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setTextColor(
                when {
                    isAct -> Color.parseColor(if (dark) "#86EFAC" else "#15803D")
                    isNxt -> Color.parseColor(if (dark) "#93C5FD" else "#1D4ED8")
                    else -> textPrimary
                }
            )
            gravity = Gravity.CENTER
        }
        box.addView(tvTitle)
        if (timeText.isNotEmpty()) {
            val tvTime = TextView(this).apply {
                text = timeText
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                setTextColor(textSecondary)
                gravity = Gravity.CENTER
            }
            box.addView(tvTime)
        }
        return box
    }

    private fun makeLessonCell(
        entry: JSONObject?,
        isAct: Boolean,
        isNxt: Boolean,
        isDone: Boolean,
        dark: Boolean,
        surface: Int,
        textPrimary: Int,
        textSecondary: Int,
        subjectSp: Float,
        teacherSp: Float
    ): View {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(7), dp(5), dp(7), dp(5))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1.0f).apply {
                rightMargin = dp(5)
            }
        }

        val bg = when {
            entry == null -> Color.parseColor(if (dark) "#0F172A" else "#F8FAFC")
            isAct -> Color.parseColor(if (dark) "#14553E" else "#DCFCE7")
            isNxt -> Color.parseColor(if (dark) "#1E3A5F" else "#DBEAFE")
            isDone -> Color.parseColor(if (dark) "#111827" else "#F8FAFC")
            else -> surface
        }
        val border = when {
            isAct && entry != null -> Color.parseColor(if (dark) "#4ADE80" else "#22C55E")
            isNxt && entry != null -> Color.parseColor("#3B82F6")
            else -> Color.parseColor(if (dark) "#1E293B" else "#E2E8F0")
        }
        applyRoundedBg(box, bg, dp(10), border)

        if (entry == null) {
            val dash = TextView(this).apply {
                text = "—"
                setTextColor(textSecondary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, subjectSp)
                gravity = Gravity.CENTER
            }
            box.addView(dash)
            return box
        }

        val subjText = formatSubjectText(entry)
        val teacherText = formatTeacherText(entry)

        val tvSubj = TextView(this).apply {
            text = subjText
            setTypeface(null, Typeface.BOLD)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, if (subjText.length > 26) (subjectSp - 2f).coerceAtLeast(10f) else subjectSp)
            setTextColor(
                when {
                    isAct -> Color.parseColor(if (dark) "#86EFAC" else "#15803D")
                    isDone -> textSecondary
                    else -> textPrimary
                }
            )
            maxLines = 3
        }
        box.addView(tvSubj)

        if (teacherText.isNotEmpty()) {
            val tvTeacher = TextView(this).apply {
                text = teacherText
                setTextSize(TypedValue.COMPLEX_UNIT_SP, teacherSp)
                setTextColor(textSecondary)
                setPadding(0, dp(2), 0, 0)
                maxLines = 2
            }
            box.addView(tvTeacher)
        }
        return box
    }

    private fun formatSubjectText(entry: JSONObject): String {
        val groups = entry.optJSONArray("groups")
        if (groups != null && groups.length() > 0) {
            val parts = mutableListOf<String>()
            for (i in 0 until groups.length()) {
                val g = groups.optJSONObject(i) ?: continue
                parts.add(g.optString("subject_name", ""))
            }
            val joined = parts.filter { it.isNotBlank() }.distinct().joinToString(" / ")
            if (joined.isNotBlank()) return joined
        }
        return entry.optString("subject_name", "—")
    }

    private fun formatTeacherText(entry: JSONObject): String {
        val groups = entry.optJSONArray("groups")
        if (groups != null && groups.length() > 0) {
            val parts = mutableListOf<String>()
            for (i in 0 until groups.length()) {
                val g = groups.optJSONObject(i) ?: continue
                val t = g.optString("teacher_short", "")
                if (t.isNotBlank()) parts.add("${g.optInt("group_number")}-т: $t")
            }
            if (parts.isNotEmpty()) return parts.joinToString("\n")
        }
        val sub = entry.optString("sub_teacher_short", "")
        if (sub.isNotBlank() && sub != "null") return "$sub (алм.)"
        val t = entry.optString("teacher_short", "")
        return if (t == "null") "" else t
    }

    private fun stepPage(delta: Int) {
        val count = payload?.optJSONArray("gradePages")?.length() ?: 0
        if (count <= 1) return
        currentPageIdx = ((currentPageIdx + delta) % count + count) % count
        lastPageSwitchMs = System.currentTimeMillis()
        lastRenderedRenderKey = ""
        renderFullDisplay()
    }

    private fun triggerSync(force: Boolean) {
        val now = System.currentTimeMillis()
        if (!force && now < nextSyncAtMs) return
        nextSyncAtMs = now + 30_000L

        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) {
                try {
                    val data = ApiClient.fetchDisplay(settings.serverUrl, settings.monitorNumber)
                    val epoch = data.optLong("serverEpochMs", 0L)
                    if (epoch > 0L) {
                        serverOffsetMs = epoch - System.currentTimeMillis()
                        db.setSetting("server_offset_ms", serverOffsetMs.toString())
                    }
                    db.saveDisplayCache("latest_${settings.monitorNumber}", data.toString())

                    val cal = Calendar.getInstance(bishkekTz).apply { timeInMillis = System.currentTimeMillis() + serverOffsetMs }
                    val syncStamp = String.format("%02d:%02d", cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE))
                    db.setSetting("last_sync_at", syncStamp)
                    settings = settings.copy(lastSyncAt = syncStamp, serverOffsetMs = serverOffsetMs)

                    // Download MP3 audio files for offline bell playback
                    val audioCfg = data.optJSONObject("audioConfig")
                    if (audioCfg != null) {
                        syncAudioFile(audioCfg.optString("exitMusicUrl", ""), "exit")
                        syncAudioFile(audioCfg.optString("entryMusicUrl", ""), "entry")
                        syncAudioFile(audioCfg.optString("anthemUrl", ""), "anthem")
                    }
                    Result.success(data)
                } catch (e: Exception) {
                    Result.failure(e)
                }
            }

            if (result.isSuccess) {
                isOnline = true
                syncFailureCount = 0
                nextSyncAtMs = System.currentTimeMillis() + 30_000L
                payload = result.getOrNull()
                lastRenderedRenderKey = ""
                renderFullDisplay()
            } else {
                isOnline = false
                syncFailureCount = (syncFailureCount + 1).coerceAtMost(5)
                val backoffMs = (30_000L shl (syncFailureCount - 1)).coerceAtMost(300_000L)
                nextSyncAtMs = System.currentTimeMillis() + backoffMs
                lastRenderedRenderKey = ""
                renderFullDisplay()
            }
        }
    }

    private fun syncAudioFile(url: String, kind: String) {
        if (url.isBlank() || url == "null") return
        val prevUrl = db.getSetting("audio_url_$kind", "")
        val dest = bellScheduler.getAudioFile(kind)
        if (prevUrl == url && dest.exists() && dest.length() > 0L) return
        if (ApiClient.downloadAudioFile(settings.serverUrl, url, dest)) {
            db.setSetting("audio_url_$kind", url)
        }
    }

    private fun sendHeartbeatAsync() {
        lifecycleScope.launch(Dispatchers.IO) {
            try {
                ApiClient.sendHeartbeat(
                    baseUrl = settings.serverUrl,
                    monitorNumber = settings.monitorNumber,
                    apkVersion = BuildConfig.VERSION_NAME,
                    androidVersion = "Android ${Build.VERSION.RELEASE}",
                    deviceName = settings.deviceName
                )
            } catch (_: Exception) {
            }
        }
    }

    private fun applyRoundedBg(view: View, fillColor: Int, radiusPx: Int, strokeColor: Int?) {
        val gd = GradientDrawable().apply {
            setColor(fillColor)
            cornerRadius = if (isLiteMode) 0f else radiusPx.toFloat()
            if (strokeColor != null) setStroke(dp(1), strokeColor)
        }
        view.background = gd
    }

    private fun parseMinutes(hhmm: String): Int? {
        val parts = hhmm.trim().split(":")
        if (parts.size < 2) return null
        val h = parts[0].toIntOrNull() ?: return null
        val m = parts[1].toIntOrNull() ?: return null
        return h * 60 + m
    }

    private fun formatSec(totalSec: Int): String {
        val s = totalSec.coerceAtLeast(0)
        return String.format("%02d:%02d", s / 60, s % 60)
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
