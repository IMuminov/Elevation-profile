package app.elevationprofile.triplogger.core

import java.time.Instant

/**
 * File exports for a day of data: GPX (opens in the web app's GPX import) and CSV (everything).
 * The writers append to any [Appendable] so large days can stream straight to a file.
 */
object Exports {
    /** Gaps longer than this start a new track segment. */
    const val SEGMENT_GAP_MS = 5 * 60_000L

    fun writeGpx(out: Appendable, name: String, points: List<Fix>) {
        out.append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n")
        out.append("<gpx version=\"1.1\" creator=\"TripLogger\" xmlns=\"http://www.topografix.com/GPX/1/1\">\n")
        out.append("<trk><name>").append(xml(name)).append("</name>\n<trkseg>\n")
        var prev: Fix? = null
        for (p in points) {
            if (prev != null && p.tsMs - prev.tsMs > SEGMENT_GAP_MS) out.append("</trkseg>\n<trkseg>\n")
            out.append("<trkpt lat=\"").append(Json.num(p.lat, 7)).append("\" lon=\"").append(Json.num(p.lng, 7)).append("\">")
            if (p.altM != null) out.append("<ele>").append(Json.num(p.altM, 1)).append("</ele>")
            out.append("<time>").append(Instant.ofEpochMilli(p.tsMs).toString()).append("</time></trkpt>\n")
            prev = p
        }
        out.append("</trkseg>\n</trk>\n</gpx>\n")
    }

    fun writePointsCsv(out: Appendable, points: List<Fix>) =
        writeCsv(out, BatchEncoder.POINT_COLUMNS, points) { BatchEncoder.pointRow(it) }

    fun writeMotionCsv(out: Appendable, motion: List<MotionSecond>) =
        writeCsv(out, BatchEncoder.MOTION_COLUMNS, motion) { BatchEncoder.motionRow(it) }

    fun writeVibrationCsv(out: Appendable, rows: List<VibrationSummary>) =
        writeCsv(out, BatchEncoder.VIBRATION_COLUMNS, rows) { BatchEncoder.vibrationRow(it) }

    fun writeWeatherCsv(out: Appendable, rows: List<WeatherReading>) =
        writeCsv(out, BatchEncoder.WEATHER_COLUMNS, rows) { BatchEncoder.weatherRow(it) }

    /** Events as CSV; the detail column is quoted (it is free text). */
    fun writeEventsCsv(out: Appendable, events: List<LogEvent>) {
        out.append(BatchEncoder.EVENT_COLUMNS.joinToString(",")).append('\n')
        for (e in events) {
            out.append(e.tsMs.toString()).append(',').append(csvText(e.type)).append(',').append(csvText(e.detail)).append('\n')
        }
    }

    fun gpx(name: String, points: List<Fix>): String = buildString { writeGpx(this, name, points) }
    fun pointsCsv(points: List<Fix>): String = buildString { writePointsCsv(this, points) }
    fun motionCsv(motion: List<MotionSecond>): String = buildString { writeMotionCsv(this, motion) }
    fun vibrationCsv(rows: List<VibrationSummary>): String = buildString { writeVibrationCsv(this, rows) }
    fun weatherCsv(rows: List<WeatherReading>): String = buildString { writeWeatherCsv(this, rows) }
    fun eventsCsv(events: List<LogEvent>): String = buildString { writeEventsCsv(this, events) }

    private fun <T> writeCsv(out: Appendable, columns: List<String>, rows: List<T>, row: (T) -> String) {
        out.append(columns.joinToString(",")).append('\n')
        for (r in rows) out.append(csvRow(row(r))).append('\n')
    }

    /** The JSON row arrays hold only numbers and null, so the CSV row is the array without brackets and nulls. */
    private fun csvRow(jsonArray: String): String =
        jsonArray.removePrefix("[").removeSuffix("]").split(",").joinToString(",") { if (it == "null") "" else it }

    private fun csvText(s: String): String =
        if (s.any { it == ',' || it == '"' || it == '\n' || it == '\r' }) "\"" + s.replace("\"", "\"\"") + "\"" else s

    private fun xml(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")
}
