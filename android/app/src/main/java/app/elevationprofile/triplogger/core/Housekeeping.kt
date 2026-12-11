package app.elevationprofile.triplogger.core

import java.time.LocalDate
import java.time.temporal.ChronoUnit

/** Storage rules (Part 1.1, 1.2). Pure. */
object Housekeeping {
    const val DAY_MS = 86_400_000L

    /** Uploaded rows are kept this long. Rows that were never uploaded are never deleted, whatever their age. */
    const val UPLOADED_KEEP_DAYS = 30
    const val LOW_FREE_BYTES = 1_000_000_000L
    const val PENDING_WARN_DAYS = 60

    /** Auto-export catches up at most this many missed days at once. */
    const val AUTO_EXPORT_MAX_DAYS = 7

    /** An export or share covers at most this many days. */
    const val RANGE_MAX_DAYS = 31

    /** Warnings for the status screen and notification; empty when all is well. */
    fun warnings(freeBytes: Long, oldestPendingMs: Long?, nowMs: Long): List<String> {
        val out = ArrayList<String>()
        if (freeBytes in 0 until LOW_FREE_BYTES) {
            out.add("Phone storage is low: %.1f GB free. Upload or export, then free space.".format(freeBytes / 1e9))
        }
        if (oldestPendingMs != null) {
            val days = (nowMs - oldestPendingMs) / DAY_MS
            if (days > PENDING_WARN_DAYS) out.add("$days days of data are waiting to upload. Nothing is deleted until it is.")
        }
        return out
    }

    /**
     * Days to auto-export at a day change: every finished day after [lastExported], up to yesterday, at most
     * [AUTO_EXPORT_MAX_DAYS] (the most recent ones). On first use ([lastExported] null) only yesterday.
     */
    fun autoExportDays(lastExported: LocalDate?, today: LocalDate): List<LocalDate> {
        val yesterday = today.minusDays(1)
        val first = when {
            lastExported == null -> yesterday
            !lastExported.isBefore(yesterday) -> return emptyList()
            else -> maxOf(lastExported.plusDays(1), today.minusDays(AUTO_EXPORT_MAX_DAYS.toLong()))
        }
        return days(first, yesterday)
    }

    /** Every day from [from] to [to] inclusive; empty if [to] is before [from]. */
    fun days(from: LocalDate, to: LocalDate): List<LocalDate> {
        val n = ChronoUnit.DAYS.between(from, to)
        return if (n < 0) emptyList() else (0..n).map { from.plusDays(it) }
    }

    /** Null when the range is fine, else a message for the person. */
    fun checkRange(from: LocalDate, to: LocalDate): String? = when {
        to.isBefore(from) -> "The end date is before the start date"
        ChronoUnit.DAYS.between(from, to) >= RANGE_MAX_DAYS -> "Pick at most $RANGE_MAX_DAYS days at a time"
        else -> null
    }
}
