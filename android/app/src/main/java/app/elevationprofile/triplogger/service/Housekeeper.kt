package app.elevationprofile.triplogger.service

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.StatFs
import app.elevationprofile.triplogger.core.Housekeeping
import app.elevationprofile.triplogger.data.LoggerDb
import app.elevationprofile.triplogger.data.Settings
import java.time.LocalDate

/** Hourly pruning and storage warnings, and the midnight auto-export (Part 1.1, 1.2). Runs on a background thread. */
class Housekeeper(private val context: Context, private val db: LoggerDb, private val settings: Settings) {

    /** Deletes uploaded rows past their keep time and refreshes the warnings. Never deletes rows not uploaded. */
    fun pruneAndCheck(nowMs: Long) {
        runCatching { db.prune(nowMs - LoggerDb.UPLOADED_KEEP_MS) }
        val free = runCatching { StatFs(context.filesDir.path).availableBytes }.getOrDefault(-1L)
        val oldest = runCatching { db.oldestPendingMs() }.getOrNull()
        LoggerStatus.freeBytes = free
        LoggerStatus.oldestPendingMs = oldest
        LoggerStatus.warnings = Housekeeping.warnings(free, oldest, nowMs)
    }

    /**
     * While no upload address is set, writes each finished day to Downloads/TripLogger once, after midnight.
     * Catches up missed days (phone off) up to a week.
     */
    fun autoExport(today: LocalDate) {
        if (settings.uploadUrl.isNotEmpty()) return
        val days = Housekeeping.autoExportDays(settings.lastAutoExport, today)
        if (days.isEmpty()) return
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            context.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED
        ) {
            LoggerStatus.lastAutoExport = "needs storage permission: open the app and export once"
            return
        }
        for (day in days) {
            val msg = try {
                Exporter.exportDays(context, day, day)
            } catch (e: Exception) {
                LoggerStatus.lastAutoExport = "failed for $day: ${e.message ?: e.javaClass.simpleName}"
                return // try again at the next check
            }
            settings.lastAutoExport = day
            LoggerStatus.lastAutoExport = "$day: $msg"
        }
    }
}
