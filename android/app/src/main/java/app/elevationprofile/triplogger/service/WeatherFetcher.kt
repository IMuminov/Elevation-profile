package app.elevationprofile.triplogger.service

import app.elevationprofile.triplogger.core.WeatherPolicy
import app.elevationprofile.triplogger.core.WeatherReading
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * One live weather reading from Open-Meteo (free, no key; data CC BY 4.0). Blocking: call it off the logger thread.
 * Only the 0.1° cell around the truck is sent. Returns the reading, or a short reason it failed.
 */
object WeatherFetcher {
    private const val TIMEOUT_MS = 20_000
    private const val MAX_BYTES = 64 * 1024

    fun fetch(lng: Double, lat: Double, nowMs: Long): Result<WeatherReading> {
        val (cLng, cLat) = WeatherPolicy.cell(lng, lat)
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(WeatherPolicy.url(cLng, cLat)).openConnection() as HttpURLConnection).apply {
                connectTimeout = TIMEOUT_MS
                readTimeout = TIMEOUT_MS
                setRequestProperty("Accept", "application/json")
            }
            val code = conn.responseCode
            if (code !in 200..299) return Result.failure(IOException("HTTP $code"))
            val text = conn.inputStream.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val buf = ByteArray(8192)
                while (out.size() < MAX_BYTES) {
                    val n = input.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                }
                out.toString("UTF-8")
            }
            WeatherPolicy.parse(text, nowMs, cLng, cLat)
                ?.let { Result.success(it) }
                ?: Result.failure(IOException("unexpected answer"))
        } catch (e: IOException) {
            Result.failure(e)
        } finally {
            conn?.disconnect()
        }
    }
}
