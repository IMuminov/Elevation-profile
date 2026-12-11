package app.elevationprofile.triplogger.service

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import app.elevationprofile.triplogger.core.Exports
import app.elevationprofile.triplogger.core.Housekeeping
import app.elevationprofile.triplogger.data.LoggerDb
import java.io.File
import java.io.OutputStream
import java.io.OutputStreamWriter
import java.io.Writer
import java.time.LocalDate
import java.time.ZoneId
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Writes recorded days as files: a GPX track plus CSV files with every column (points, motion, events, vibration,
 * weather).
 * - [exportDays]: one set of files per day into Downloads/TripLogger.
 * - [shareIntent]: all the days in one zip, handed to the system share sheet through [ShareProvider].
 */
object Exporter {
    private const val FOLDER = "TripLogger"

    /** One day's files as (name, mime, writer). Null when nothing was recorded that day. */
    private fun dayFiles(context: Context, day: LocalDate): List<Triple<String, String, (Writer) -> Unit>>? {
        val zone = ZoneId.systemDefault()
        val from = day.atStartOfDay(zone).toInstant().toEpochMilli()
        val to = day.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
        val db = LoggerDb.get(context)
        val points = db.pointsBetween(from, to)
        val motion = db.motionBetween(from, to)
        val vibration = db.vibrationBetween(from, to)
        if (points.isEmpty() && motion.isEmpty() && vibration.isEmpty()) return null
        val events = db.eventsBetween(from, to)
        val weather = db.weatherBetween(from, to)
        val base = "trip-$day"
        return listOf(
            Triple("$base.gpx", "application/gpx+xml") { w: Writer -> Exports.writeGpx(w, "Trip $day", points) },
            Triple("$base-points.csv", "text/csv") { w: Writer -> Exports.writePointsCsv(w, points) },
            Triple("$base-motion.csv", "text/csv") { w: Writer -> Exports.writeMotionCsv(w, motion) },
            Triple("$base-events.csv", "text/csv") { w: Writer -> Exports.writeEventsCsv(w, events) },
            Triple("$base-vibration.csv", "text/csv") { w: Writer -> Exports.writeVibrationCsv(w, vibration) },
            Triple("$base-weather.csv", "text/csv") { w: Writer -> Exports.writeWeatherCsv(w, weather) },
        )
    }

    /** Writes each day from [from] to [to] to Downloads/TripLogger. Returns a short message for the person. */
    fun exportDays(context: Context, from: LocalDate, to: LocalDate): String {
        Housekeeping.checkRange(from, to)?.let { return it }
        var written = 0
        for (day in Housekeeping.days(from, to)) {
            val files = dayFiles(context, day) ?: continue
            for ((name, mime, write) in files) writeDownload(context, name, mime, write)
            written++
        }
        return when {
            written == 0 -> "Nothing recorded on ${label(from, to)}"
            else -> "Saved $written day(s) of files to Downloads/$FOLDER"
        }
    }

    /** Builds one zip with every day from [from] to [to] and returns a share intent for it, or a message on failure. */
    fun shareIntent(context: Context, from: LocalDate, to: LocalDate): Pair<Intent?, String> {
        Housekeeping.checkRange(from, to)?.let { return null to it }
        val dir = File(context.cacheDir, ShareProvider.DIR).apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() } // only the latest share is kept
        val name = if (from == to) "trip-$from.zip" else "trip-${from}_to_$to.zip"
        val zipFile = File(dir, name)
        var days = 0
        ZipOutputStream(zipFile.outputStream().buffered()).use { zip ->
            for (day in Housekeeping.days(from, to)) {
                val files = dayFiles(context, day) ?: continue
                for ((file, _, write) in files) {
                    zip.putNextEntry(ZipEntry(file))
                    val w = OutputStreamWriter(NonClosing(zip), Charsets.UTF_8)
                    write(w)
                    w.flush()
                    zip.closeEntry()
                }
                days++
            }
        }
        if (days == 0) {
            zipFile.delete()
            return null to "Nothing recorded on ${label(from, to)}"
        }
        val uri = ShareProvider.uriFor(context, zipFile)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "application/zip"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, "Trip Logger ${label(from, to)}")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        return Intent.createChooser(send, "Share trip data") to "$days day(s), ${zipFile.length() / 1024} KB"
    }

    private fun label(from: LocalDate, to: LocalDate) = if (from == to) "$from" else "$from to $to"

    private fun writeDownload(context: Context, name: String, mime: String, write: (Writer) -> Unit) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name)
                put(MediaStore.Downloads.MIME_TYPE, mime)
                put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/$FOLDER")
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: error("Could not create $name")
            val out = resolver.openOutputStream(uri) ?: error("Could not write $name")
            out.buffered().writer(Charsets.UTF_8).use(write)
        } else {
            @Suppress("DEPRECATION")
            val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), FOLDER)
            dir.mkdirs()
            File(dir, name).bufferedWriter(Charsets.UTF_8).use(write)
        }
    }

    /** Lets a writer flush into a zip entry without closing the whole zip. */
    private class NonClosing(private val out: OutputStream) : OutputStream() {
        override fun write(b: Int) = out.write(b)
        override fun write(b: ByteArray, off: Int, len: Int) = out.write(b, off, len)
        override fun flush() = out.flush()
        override fun close() = out.flush()
    }
}
