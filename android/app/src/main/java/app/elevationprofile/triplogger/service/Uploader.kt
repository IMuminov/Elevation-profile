package app.elevationprofile.triplogger.service

import app.elevationprofile.triplogger.BuildConfig
import app.elevationprofile.triplogger.core.BatchEncoder
import app.elevationprofile.triplogger.data.LoggerDb
import app.elevationprofile.triplogger.data.Settings
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.zip.GZIPOutputStream

/** Sends pending rows to the upload address in batches. Runs on a background thread; never throws. */
class Uploader(private val db: LoggerDb, private val settings: Settings) {

    /** Uploads until nothing is pending. Returns true when everything went (or there was nothing to send). */
    fun uploadAll(): Boolean {
        val url = settings.uploadUrl
        if (url.isEmpty()) {
            LoggerStatus.lastUploadResult = "no upload address set: data stays on the phone"
            return true
        }
        if (!url.startsWith("https://")) {
            LoggerStatus.lastUploadResult = "upload address must start with https://"
            return false
        }
        var sent = 0
        // A receiver older than upload v3 answers 400 to a batch with weather. Then this run sends v2 batches without
        // it: the rest of the queue keeps flowing and the weather rows wait on the phone until the receiver is updated.
        var weatherRefused = false
        repeat(MAX_BATCHES_PER_RUN) {
            val points = db.pendingPoints(BATCH_ROWS)
            val motion = db.pendingMotion(BATCH_ROWS)
            val events = db.pendingEvents(BATCH_ROWS)
            val vibration = db.pendingVibration(BATCH_ROWS)
            val weather = if (weatherRefused) LoggerDb.Pending(-1L, emptyList()) else db.pendingWeather(BATCH_ROWS)
            if (points.rows.isEmpty() && motion.rows.isEmpty() && events.rows.isEmpty() && vibration.rows.isEmpty() &&
                weather.rows.isEmpty()
            ) {
                return finish(sent, weatherRefused)
            }
            fun body(withWeather: Boolean) = BatchEncoder.encode(
                settings.deviceId, UUID.randomUUID().toString(), System.currentTimeMillis(), BuildConfig.VERSION_NAME,
                points.rows, motion.rows, events.rows, vibration.rows, if (withWeather) weather.rows else null,
            )
            var weatherSent = !weatherRefused
            var error = post(url, settings.uploadToken, body(weatherSent))
            if (error == HTTP_400 && weatherSent) {
                weatherRefused = true
                weatherSent = false
                val onlyWeather = points.rows.isEmpty() && motion.rows.isEmpty() && events.rows.isEmpty() && vibration.rows.isEmpty()
                if (onlyWeather) return finish(sent, true)
                error = post(url, settings.uploadToken, body(false))
            }
            if (error != null) {
                LoggerStatus.uploadFailures++
                LoggerStatus.lastUploadResult = "failed: $error"
                return false
            }
            if (points.maxId >= 0) db.markUploaded("points", points.maxId)
            if (motion.maxId >= 0) db.markUploaded("motion", motion.maxId)
            if (events.maxId >= 0) db.markUploaded("events", events.maxId)
            if (vibration.maxId >= 0) db.markUploaded("vibration", vibration.maxId)
            if (weatherSent && weather.maxId >= 0) db.markUploaded("weather", weather.maxId)
            sent += points.rows.size + motion.rows.size + events.rows.size + vibration.rows.size +
                (if (weatherSent) weather.rows.size else 0)
        }
        return finish(sent, weatherRefused)
    }

    private fun finish(sent: Int, weatherRefused: Boolean): Boolean {
        LoggerStatus.uploadFailures = 0
        LoggerStatus.lastUploadMs = System.currentTimeMillis()
        LoggerStatus.lastUploadResult = (if (sent > 0) "ok, $sent rows" else "ok, nothing new") +
            (if (weatherRefused) " (the receiver does not take weather yet: update the bot; weather waits on the phone)" else "")
        return true
    }

    /** Returns null on success, or a short reason. */
    private fun post(url: String, token: String, body: String): String? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(url).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = TIMEOUT_MS
                readTimeout = TIMEOUT_MS
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Content-Encoding", "gzip")
                if (token.isNotEmpty()) setRequestProperty("Authorization", "Bearer $token")
            }
            GZIPOutputStream(conn.outputStream).use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            if (code in 200..299) null else "HTTP $code"
        } catch (e: IOException) {
            e.javaClass.simpleName + (e.message?.let { ": $it" } ?: "")
        } finally {
            conn?.disconnect()
        }
    }

    companion object {
        private const val BATCH_ROWS = 1200
        private const val MAX_BATCHES_PER_RUN = 50
        private const val TIMEOUT_MS = 30_000
        private const val HTTP_400 = "HTTP 400"
    }
}
