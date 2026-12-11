package app.elevationprofile.triplogger.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import app.elevationprofile.triplogger.data.Settings

/** Restarts the service after a reboot or an app update, if the person had started it. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val ok = intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED
        if (!ok || !Settings(context).serviceEnabled) return
        runCatching { LoggerService.send(context) }
    }
}
