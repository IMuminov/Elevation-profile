package app.elevationprofile.triplogger.service

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import app.elevationprofile.triplogger.core.Exports
import app.elevationprofile.triplogger.data.LoggerDb
import java.io.File
import java.time.LocalDate
import java.time.ZoneId

/** Writes one day's data to Downloads/TripLogger: a GPX track plus CSV files with every column. */
object Exporter {
    /** Returns a short message for the person. */
    fun exportDay(context: Context, day: LocalDate): String {
        val zone = ZoneId.systemDefault()
        val from = day.atStartOfDay(zone).toInstant().toEpochMilli()
        val to = day.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
        val db = LoggerDb.get(context)
        val points = db.pointsBetween(from, to)
        val motion = db.motionBetween(from, to)
        if (points.isEmpty() && motion.isEmpty()) return "Nothing recorded on $day"
        val base = "trip-$day"
        write(context, "$base.gpx", "application/gpx+xml", Exports.gpx("Trip $day", points))
        write(context, "$base-points.csv", "text/csv", Exports.pointsCsv(points))
        write(context, "$base-motion.csv", "text/csv", Exports.motionCsv(motion))
        return "Saved $base files (${points.size} points) to Downloads/$FOLDER"
    }

    private fun write(context: Context, name: String, mime: String, text: String) {
        val bytes = text.toByteArray(Charsets.UTF_8)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name)
                put(MediaStore.Downloads.MIME_TYPE, mime)
                put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/$FOLDER")
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: error("Could not create $name")
            resolver.openOutputStream(uri)?.use { it.write(bytes) } ?: error("Could not write $name")
        } else {
            @Suppress("DEPRECATION")
            val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), FOLDER)
            dir.mkdirs()
            File(dir, name).writeBytes(bytes)
        }
    }

    private const val FOLDER = "TripLogger"
}
