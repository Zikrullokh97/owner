package com.edusphere.smartschool.ui

import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.edusphere.smartschool.BuildConfig
import com.edusphere.smartschool.R
import com.edusphere.smartschool.data.ApiClient
import com.edusphere.smartschool.data.MonitorSettings
import com.edusphere.smartschool.data.OfflineDbHelper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class SetupActivity : AppCompatActivity() {

    private lateinit var db: OfflineDbHelper
    private lateinit var statusText: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        db = OfflineDbHelper(this)
        val current = db.loadSettings()

        val root = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#0B1120"))
            isFillViewport = true
        }

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val pad = dp(24)
            setPadding(pad, pad, pad, pad)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }

        val title = TextView(this).apply {
            text = "Мониторду туташтыруу жана жөндөөлөр"
            textSize = 22f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#F8FAFC"))
        }
        val subtitle = TextView(this).apply {
            text = "Гафур Гулям атындагы жалпы орто билим берүү мектеби • v${BuildConfig.VERSION_NAME}"
            textSize = 13f
            setTextColor(Color.parseColor("#94A3B8"))
            setPadding(0, dp(4), 0, dp(16))
        }
        container.addView(title)
        container.addView(subtitle)

        val etServer = addField(container, "Сервер дареги", current.serverUrl, InputType.TYPE_TEXT_VARIATION_URI)
        val etMonitorNum = addField(container, "Монитор номери (1, 2, 3...)", current.monitorNumber.toString(), InputType.TYPE_CLASS_NUMBER)
        val etMonitorName = addField(container, "Монитор аталышы", current.monitorName, InputType.TYPE_CLASS_TEXT)
        val etLocation = addField(container, "Жайгашуусу", current.monitorLocation, InputType.TYPE_CLASS_TEXT)
        val etPairingCode = addField(container, "Байланыш коду (милдеттүү эмес)", current.pairingCode, InputType.TYPE_CLASS_TEXT)
        val etDeviceName = addField(container, "Түзмөк аталышы", current.deviceName, InputType.TYPE_CLASS_TEXT)

        val volLabel = TextView(this).apply {
            text = "Коңгуроо үнүнүн деңгээли: ${current.volume}%"
            textSize = 14f
            setTextColor(Color.parseColor("#E2E8F0"))
            setPadding(0, dp(12), 0, dp(4))
        }
        val seekVolume = SeekBar(this).apply {
            max = 100
            progress = current.volume
            isFocusable = true
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(sb: SeekBar?, progress: Int, fromUser: Boolean) {
                    volLabel.text = "Коңгуроо үнүнүн деңгээли: $progress%"
                }
                override fun onStartTrackingTouch(sb: SeekBar?) {}
                override fun onStopTrackingTouch(sb: SeekBar?) {}
            })
        }
        container.addView(volLabel)
        container.addView(seekVolume)

        val themeLabel = TextView(this).apply {
            text = "Дизайн режими"
            textSize = 14f
            setTextColor(Color.parseColor("#E2E8F0"))
            setPadding(0, dp(14), 0, dp(6))
        }
        val themeGroup = RadioGroup(this).apply {
            orientation = LinearLayout.HORIZONTAL
        }
        val rbAuto = RadioButton(this).apply { text = "Авто"; setTextColor(Color.WHITE); id = 1001 }
        val rbLight = RadioButton(this).apply { text = "Жарык"; setTextColor(Color.WHITE); id = 1002 }
        val rbDark = RadioButton(this).apply { text = "Караңгы"; setTextColor(Color.WHITE); id = 1003 }
        themeGroup.addView(rbAuto)
        themeGroup.addView(rbLight)
        themeGroup.addView(rbDark)
        when (current.themeMode) {
            "light" -> themeGroup.check(rbLight.id)
            "dark" -> themeGroup.check(rbDark.id)
            else -> themeGroup.check(rbAuto.id)
        }
        container.addView(themeLabel)
        container.addView(themeGroup)

        val cbBoot = CheckBox(this).apply {
            text = "Телевизор күйгөндө автоматтык ачуу (BOOT_COMPLETED)"
            setTextColor(Color.parseColor("#E2E8F0"))
            isChecked = current.autoStartBoot
            setPadding(0, dp(12), 0, dp(12))
        }
        container.addView(cbBoot)

        statusText = TextView(this).apply {
            text = ""
            textSize = 13f
            setTextColor(Color.parseColor("#93C5FD"))
            setPadding(0, dp(6), 0, dp(10))
        }
        container.addView(statusText)

        val btnRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.START
        }

        val btnSave = Button(this).apply {
            text = "Туташуу жана сактоо"
            setTextColor(Color.WHITE)
            setBackgroundResource(R.drawable.focus_button_bg)
            isFocusable = true
            setPadding(dp(20), dp(12), dp(20), dp(12))
        }

        val btnExit = Button(this).apply {
            text = "Жабык / Чыгуу"
            setTextColor(Color.parseColor("#CBD5E1"))
            setBackgroundResource(R.drawable.focus_button_bg)
            isFocusable = true
            setPadding(dp(20), dp(12), dp(20), dp(12))
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { leftMargin = dp(12) }
            layoutParams = lp
        }

        btnRow.addView(btnSave)
        btnRow.addView(btnExit)
        container.addView(btnRow)
        root.addView(container)
        setContentView(root)

        btnSave.requestFocus()

        btnSave.setOnClickListener {
            val serverUrl = etServer.text.toString().trim().ifEmpty { "https://edusphere-smart-school.onrender.com" }
            val monNum = etMonitorNum.text.toString().trim().toIntOrNull()?.coerceIn(1, 20) ?: 1
            val monName = etMonitorName.text.toString().trim().ifEmpty { "Монитор №$monNum" }
            val loc = etLocation.text.toString().trim().ifEmpty { "Борбордук холл" }
            val code = etPairingCode.text.toString().trim()
            val devName = etDeviceName.text.toString().trim().ifEmpty { Build.MODEL ?: "Android" }
            val theme = when (themeGroup.checkedRadioButtonId) {
                rbLight.id -> "light"
                rbDark.id -> "dark"
                else -> "auto"
            }
            val newSettings = MonitorSettings(
                serverUrl = serverUrl,
                monitorNumber = monNum,
                monitorName = monName,
                monitorLocation = loc,
                pairingCode = code,
                deviceName = devName,
                themeMode = theme,
                volume = seekVolume.progress,
                autoStartBoot = cbBoot.isChecked,
                isPaired = true,
                lastSyncAt = current.lastSyncAt,
                serverOffsetMs = current.serverOffsetMs
            )
            db.saveSettings(newSettings)
            btnSave.isEnabled = false
            statusText.setTextColor(Color.parseColor("#93C5FD"))
            statusText.text = "Серверге туташууда..."

            lifecycleScope.launch {
                val pairResult = withContext(Dispatchers.IO) {
                    try {
                        val res = ApiClient.pairMonitor(
                            baseUrl = newSettings.serverUrl,
                            monitorNumber = newSettings.monitorNumber,
                            monitorName = newSettings.monitorName,
                            location = newSettings.monitorLocation,
                            pairingCode = newSettings.pairingCode,
                            deviceName = newSettings.deviceName,
                            apkVersion = BuildConfig.VERSION_NAME,
                            androidVersion = "Android ${Build.VERSION.RELEASE}",
                            themeMode = newSettings.themeMode,
                            volume = newSettings.volume
                        )
                        val display = ApiClient.fetchDisplay(newSettings.serverUrl, newSettings.monitorNumber)
                        db.saveDisplayCache("latest_${newSettings.monitorNumber}", display.toString())
                        Result.success(res)
                    } catch (e: Exception) {
                        Result.failure(e)
                    }
                }
                btnSave.isEnabled = true
                if (pairResult.isSuccess) {
                    statusText.setTextColor(Color.parseColor("#4ADE80"))
                    statusText.text = "Ийгиликтүү туташтырылды!"
                    openDisplay()
                } else {
                    val cached = db.getDisplayCache("latest_${newSettings.monitorNumber}")
                    if (cached != null) {
                        statusText.setTextColor(Color.parseColor("#FBBF24"))
                        statusText.text = "Серверге туташуу мүмкүн болбоду, оффлайн кэш ачылат..."
                        openDisplay()
                    } else {
                        statusText.setTextColor(Color.parseColor("#F87171"))
                        statusText.text = "Ката: ${pairResult.exceptionOrNull()?.message ?: "Сервер жеткиликтүү эмес"}"
                    }
                }
            }
        }

        btnExit.setOnClickListener {
            if (current.isPaired) {
                openDisplay()
            } else {
                finishAffinity()
            }
        }
    }

    private fun openDisplay() {
        val intent = Intent(this, DisplayActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        startActivity(intent)
        finish()
    }

    private fun addField(parent: LinearLayout, label: String, initialValue: String, inputType: Int): EditText {
        val tv = TextView(this).apply {
            text = label
            textSize = 13f
            setTextColor(Color.parseColor("#94A3B8"))
            setPadding(0, dp(8), 0, dp(4))
        }
        val et = EditText(this).apply {
            setText(initialValue)
            this.inputType = inputType
            setTextColor(Color.parseColor("#F8FAFC"))
            setHintTextColor(Color.parseColor("#64748B"))
            setBackgroundColor(Color.parseColor("#151F32"))
            val p = dp(10)
            setPadding(p, p, p, p)
            isFocusable = true
            isFocusableInTouchMode = true
        }
        parent.addView(tv)
        parent.addView(et)
        return et
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
