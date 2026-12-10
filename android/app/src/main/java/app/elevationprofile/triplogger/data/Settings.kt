package app.elevationprofile.triplogger.data

import android.content.Context
import app.elevationprofile.triplogger.core.Mode
import java.util.UUID

/** App settings, stored only on this phone. The upload token never leaves the phone except in upload requests. */
class Settings(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("settings", Context.MODE_PRIVATE)

    val deviceId: String
        get() = prefs.getString(KEY_DEVICE, null) ?: UUID.randomUUID().toString().also {
            prefs.edit().putString(KEY_DEVICE, it).apply()
        }

    var mode: Mode
        get() = runCatching { Mode.valueOf(prefs.getString(KEY_MODE, null) ?: "") }.getOrDefault(Mode.POWER)
        set(v) = prefs.edit().putString(KEY_MODE, v.name).apply()

    var stopDelayMin: Int
        get() = prefs.getInt(KEY_STOP_DELAY, 10)
        set(v) = prefs.edit().putInt(KEY_STOP_DELAY, v.coerceIn(0, 240)).apply()

    var uploadUrl: String
        get() = prefs.getString(KEY_URL, "") ?: ""
        set(v) = prefs.edit().putString(KEY_URL, v.trim()).apply()

    var uploadToken: String
        get() = prefs.getString(KEY_TOKEN, "") ?: ""
        set(v) = prefs.edit().putString(KEY_TOKEN, v.trim()).apply()

    var uploadEveryMin: Int
        get() = prefs.getInt(KEY_UPLOAD_EVERY, 5)
        set(v) = prefs.edit().putInt(KEY_UPLOAD_EVERY, v.coerceIn(1, 240)).apply()

    /** The service runs (and restarts after a reboot) once the person has started it from the app. */
    var serviceEnabled: Boolean
        get() = prefs.getBoolean(KEY_ENABLED, false)
        set(v) = prefs.edit().putBoolean(KEY_ENABLED, v).apply()

    companion object {
        const val RETENTION_DAYS = 30
        const val MAX_KEEP_DAYS = 120
        private const val KEY_DEVICE = "device_id"
        private const val KEY_MODE = "mode"
        private const val KEY_STOP_DELAY = "stop_delay_min"
        private const val KEY_URL = "upload_url"
        private const val KEY_TOKEN = "upload_token"
        private const val KEY_UPLOAD_EVERY = "upload_every_min"
        private const val KEY_ENABLED = "service_enabled"
    }
}
