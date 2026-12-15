package com.edusphere.smartschool.boot

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.edusphere.smartschool.data.OfflineDbHelper
import com.edusphere.smartschool.ui.DisplayActivity

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED || action == "android.intent.action.QUICKBOOT_POWERON") {
            val db = OfflineDbHelper(context)
            val settings = db.loadSettings()
            if (settings.autoStartBoot && settings.isPaired) {
                val launch = Intent(context, DisplayActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                }
                context.startActivity(launch)
            }
        }
    }
}
