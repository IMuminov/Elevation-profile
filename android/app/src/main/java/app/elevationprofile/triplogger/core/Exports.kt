package app.elevationprofile.triplogger.core

import java.time.Instant

/** File exports for a day of data: GPX (opens in the web app's GPX import) and CSV (everything). */
object Exports {
    /** Gaps longer than this start a new track segment. */
    const val SEGMENT_GAP_MS = 5 * 60_000L

    fun gpx(name: String, points: List<Fix>): String = buildString {
        append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n")
        append("<gpx version=\"1.1\" creator=\"TripLogger\" xmlns=\"http://www.topografix.com/GPX/1/1\">\n")
        append("<trk><name>").append(xml(name)).append("</name>\n<trkseg>\n")
        var prev: Fix? = null
        for (p in points) {
            if (prev != null && p.tsMs - prev.tsMs > SEGMENT_GAP_MS) append("</trkseg>\n<trkseg>\n")
            append("<trkpt lat=\"").append(Json.num(p.lat, 7)).append("\" lon=\"").append(Json.num(p.lng, 7)).append("\">")
            if (p.altM != null) append("<ele>").append(Json.num(p.altM, 1)).append("</ele>")
            append("<time>").append(Instant.ofEpochMilli(p.tsMs)).append("</time></trkpt>\n")
            prev = p
        }
        append("</trkseg>\n</trk>\n</gpx>\n")
    }

    fun pointsCsv(points: List<Fix>): String = buildString {
        append(BatchEncoder.POINT_COLUMNS.joinToString(",")).append('\n')
        for (p in points) append(csvRow(BatchEncoder.pointRow(p))).append('\n')
    }

    fun motionCsv(motion: List<MotionSecond>): String = buildString {
        append(BatchEncoder.MOTION_COLUMNS.joinToString(",")).append('\n')
        for (m in motion) append(csvRow(BatchEncoder.motionRow(m))).append('\n')
    }

    /** The JSON row arrays hold only numbers and null, so the CSV row is the array without brackets and nulls. */
    private fun csvRow(jsonArray: String): String =
        jsonArray.removePrefix("[").removeSuffix("]").split(",").joinToString(",") { if (it == "null") "" else it }

    private fun xml(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")
}
