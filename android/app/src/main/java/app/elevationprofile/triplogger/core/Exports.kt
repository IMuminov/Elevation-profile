package app.elevationprofile.triplogger.core

/**
 * File exports for a day of data: one CSV per table, with the same columns as the upload (no GPX since 0.4.0:
 * it repeated the points file).
 * The writers append to any [Appendable] so large days can stream straight to a file.
 */
object Exports {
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

}
