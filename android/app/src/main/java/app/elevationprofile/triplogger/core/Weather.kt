package app.elevationprofile.triplogger.core

import java.net.URLEncoder
import kotlin.math.floor

/**
 * One live weather reading, fetched while recording (upload v3, docs/trip-logger/UPLOAD.md). It is the weather model's
 * "current" value (Open-Meteo, 15-minute data in North America) for the cell the truck was in: wind, temperature,
 * pressure, humidity, rain and snow, which are the weather that moves fuel use.
 * Units: m/s, degrees (wind FROM, meteorological), °C, %, hPa, mm, cm. Any value may be missing.
 */
data class WeatherReading(
    /** When the phone fetched it (UTC ms): the truck was in the cell then. */
    val tsMs: Long,
    /** The model's own time for the values (start of its 15-minute interval), or null. */
    val validMs: Long?,
    /** Length of that interval (s): precipitation is the amount over it. */
    val intervalS: Int?,
    /** The cell centre that was asked for (never the exact fix). */
    val lng: Double,
    val lat: Double,
    val tempC: Double?,
    val rhPct: Double?,
    /** Pressure at the ground's own height (what air density needs), not sea level. */
    val pressureHpa: Double?,
    val windMps: Double?,
    val windDirDeg: Double?,
    val gustMps: Double?,
    val precipMm: Double?,
    val rainMm: Double?,
    val snowCm: Double?,
    /** WMO weather code (0 clear … 61 rain … 71 snow … 95 thunderstorm). */
    val code: Int?,
)

/** When to fetch, where to ask, and how to read the answer (pure). */
object WeatherPolicy {
    /** One reading per 15 minutes: the model's own step, and about 100 calls a day. */
    const val INTERVAL_MS = 15 * 60_000L
    /** After a failure (no signal), try again this soon, not on every 10 s tick. */
    const val RETRY_MS = 2 * 60_000L
    /** A fix older than this does not say where the truck is. */
    const val FIX_MAX_AGE_MS = 10 * 60_000L
    /** Requests carry only a 0.1° cell (about 10 km), never the exact position. */
    const val CELL_DEG = 0.1
    const val FIELDS = "temperature_2m,relative_humidity_2m,surface_pressure,wind_speed_10m,wind_direction_10m," +
        "wind_gusts_10m,precipitation,rain,snowfall,weather_code"
    const val BASE_URL = "https://api.open-meteo.com/v1/forecast"

    /** Is a fetch due? [lastOkMs] = last reading stored, [lastTryMs] = last attempt (either may be null). */
    fun due(nowMs: Long, lastOkMs: Long?, lastTryMs: Long?): Boolean {
        val stale = lastOkMs == null || nowMs - lastOkMs >= INTERVAL_MS || nowMs < lastOkMs // a clock set back
        val rested = lastTryMs == null || nowMs - lastTryMs >= RETRY_MS || nowMs < lastTryMs
        return stale && rested
    }

    /** The centre of the 0.1° cell holding the point, rounded to 3 decimals. */
    fun cell(lng: Double, lat: Double): Pair<Double, Double> {
        fun c(x: Double) = Math.round((floor(x / CELL_DEG) + 0.5) * CELL_DEG * 1000.0) / 1000.0
        return c(lng) to c(lat)
    }

    fun url(cellLng: Double, cellLat: Double): String =
        "$BASE_URL?latitude=${Json.num(cellLat, 3)}&longitude=${Json.num(cellLng, 3)}" +
            "&current=${URLEncoder.encode(FIELDS, "UTF-8")}&wind_speed_unit=ms&timezone=GMT&timeformat=unixtime"

    /**
     * Open-Meteo's answer → a reading, or null when it is not one (an error object, no wind and no temperature).
     * [tsMs] is the fetch time; [lng]/[lat] the cell that was asked for.
     */
    fun parse(body: String, tsMs: Long, lng: Double, lat: Double): WeatherReading? {
        val root = runCatching { JsonReader.parse(body) }.getOrNull() as? Map<*, *> ?: return null
        val cur = root["current"] as? Map<*, *> ?: return null
        fun d(k: String): Double? = (cur[k] as? Double)?.takeIf { it.isFinite() }
        val wind = d("wind_speed_10m")
        val temp = d("temperature_2m")
        if (wind == null && temp == null) return null
        return WeatherReading(
            tsMs = tsMs,
            validMs = d("time")?.let { (it * 1000).toLong() },
            intervalS = d("interval")?.toInt(),
            lng = lng,
            lat = lat,
            tempC = temp,
            rhPct = d("relative_humidity_2m"),
            pressureHpa = d("surface_pressure"),
            windMps = wind,
            windDirDeg = d("wind_direction_10m"),
            gustMps = d("wind_gusts_10m"),
            precipMm = d("precipitation"),
            rainMm = d("rain"),
            snowCm = d("snowfall"),
            code = d("weather_code")?.toInt(),
        )
    }
}
