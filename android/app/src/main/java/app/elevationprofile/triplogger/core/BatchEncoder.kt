package app.elevationprofile.triplogger.core

/**
 * The upload body (docs/trip-logger/UPLOAD.md). Rows are compact arrays; the column order is listed in
 * [POINT_COLUMNS], [MOTION_COLUMNS], [EVENT_COLUMNS], [VIBRATION_COLUMNS] and [WEATHER_COLUMNS] and is also sent in
 * the body.
 */
object BatchEncoder {
    val POINT_COLUMNS = listOf("ts", "lng", "lat", "alt_m", "speed_mps", "bearing_deg", "hacc_m", "vacc_m", "speedacc_mps", "pressure_hpa")
    val MOTION_COLUMNS = listOf(
        "ts", "n", "lin_x", "lin_y", "lin_z", "grav_x", "grav_y", "grav_z",
        "long", "lat", "vert", "long_max", "long_min", "lat_abs_max", "vert_std", "handled",
    )
    val EVENT_COLUMNS = listOf("ts", "type", "detail")
    val VIBRATION_COLUMNS = listOf(
        "ts", "n", "rate_hz", "mag_std", "band_low", "band_mid", "band_high", "peak_hz", "peak_amp",
    )
    val WEATHER_COLUMNS = listOf(
        "ts", "valid_ts", "interval_s", "lng", "lat", "temp_c", "rh_pct", "pressure_hpa",
        "wind_mps", "wind_dir_deg", "gust_mps", "precip_mm", "rain_mm", "snow_cm", "code",
    )

    /** Upload format version: 2 added the `vibration` table, 3 the `weather` table (docs/trip-logger/UPLOAD.md). */
    const val VERSION = 3

    /** The version of a batch without weather rows, for a receiver that does not take v3 yet. */
    const val VERSION_NO_WEATHER = 2

    fun pointRow(f: Fix): String = listOf(
        f.tsMs.toString(), Json.num(f.lng, 7), Json.num(f.lat, 7), Json.num(f.altM, 1),
        Json.num(f.speedMps, 2), Json.num(f.bearingDeg, 1), Json.num(f.hAccM, 1), Json.num(f.vAccM, 1),
        Json.num(f.speedAccMps, 2), Json.num(f.pressureHpa, 2),
    ).joinToString(",", "[", "]")

    fun motionRow(m: MotionSecond): String = listOf(
        m.tsMs.toString(), m.samples.toString(),
        Json.num(m.linear.x, 3), Json.num(m.linear.y, 3), Json.num(m.linear.z, 3),
        Json.num(m.gravity.x, 3), Json.num(m.gravity.y, 3), Json.num(m.gravity.z, 3),
        Json.num(m.longitudinal, 3), Json.num(m.lateral, 3), Json.num(m.vertical, 3),
        Json.num(m.longMax, 3), Json.num(m.longMin, 3), Json.num(m.latAbsMax, 3), Json.num(m.vertStd, 3),
        if (m.handled) "1" else "0",
    ).joinToString(",", "[", "]")

    fun vibrationRow(v: VibrationSummary): String = listOf(
        v.tsMs.toString(), v.samples.toString(), Json.num(v.rateHz, 1), Json.num(v.magStd, 4),
        Json.num(v.bandLow, 4), Json.num(v.bandMid, 4), Json.num(v.bandHigh, 4),
        Json.num(v.peakHz, 1), Json.num(v.peakAmp, 4),
    ).joinToString(",", "[", "]")

    fun weatherRow(w: WeatherReading): String = listOf(
        w.tsMs.toString(), w.validMs?.toString() ?: "null", w.intervalS?.toString() ?: "null",
        Json.num(w.lng, 3), Json.num(w.lat, 3), Json.num(w.tempC, 1), Json.num(w.rhPct, 0), Json.num(w.pressureHpa, 1),
        Json.num(w.windMps, 2), Json.num(w.windDirDeg, 0), Json.num(w.gustMps, 2), Json.num(w.precipMm, 2),
        Json.num(w.rainMm, 2), Json.num(w.snowCm, 2), w.code?.toString() ?: "null",
    ).joinToString(",", "[", "]")

    fun eventRow(e: LogEvent): String = "[${e.tsMs},${Json.str(e.type)},${Json.str(e.detail)}]"

    fun encode(
        deviceId: String,
        batchId: String,
        sentAtMs: Long,
        appVersion: String,
        points: List<Fix>,
        motion: List<MotionSecond>,
        events: List<LogEvent>,
        vibration: List<VibrationSummary> = emptyList(),
        weather: List<WeatherReading>? = emptyList(),
    ): String {
        // null weather = a v2 batch (no weather table at all), for a receiver that refuses v3
        val version = if (weather == null) VERSION_NO_WEATHER else VERSION
        fun cols(c: List<String>) = c.joinToString(",", "[", "]") { Json.str(it) }
        return buildString {
            append("{\"v\":").append(version)
            append(",\"device\":").append(Json.str(deviceId))
            append(",\"batch\":").append(Json.str(batchId))
            append(",\"sent_at\":").append(sentAtMs)
            append(",\"app\":").append(Json.str(appVersion))
            append(",\"columns\":{\"points\":").append(cols(POINT_COLUMNS))
            append(",\"motion\":").append(cols(MOTION_COLUMNS))
            append(",\"events\":").append(cols(EVENT_COLUMNS))
            append(",\"vibration\":").append(cols(VIBRATION_COLUMNS))
            if (weather != null) append(",\"weather\":").append(cols(WEATHER_COLUMNS))
            append('}')
            append(",\"points\":").append(points.joinToString(",", "[", "]") { pointRow(it) })
            append(",\"motion\":").append(motion.joinToString(",", "[", "]") { motionRow(it) })
            append(",\"events\":").append(events.joinToString(",", "[", "]") { eventRow(it) })
            append(",\"vibration\":").append(vibration.joinToString(",", "[", "]") { vibrationRow(it) })
            if (weather != null) append(",\"weather\":").append(weather.joinToString(",", "[", "]") { weatherRow(it) })
            append('}')
        }
    }
}
