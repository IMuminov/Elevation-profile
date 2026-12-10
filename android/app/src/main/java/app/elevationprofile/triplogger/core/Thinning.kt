package app.elevationprofile.triplogger.core

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sqrt

/**
 * Keeps every second while the truck moves and one record per [parkedEveryMs] while it is parked,
 * so a day parked at a shipper does not fill the phone.
 */
class Thinning(
    private val movingSpeedMps: Double = 1.0,
    private val parkedEveryMs: Long = 30_000,
    private val moveM: Double = 25.0,
    /** Keep full-rate records this long after the last moving fix (catches the final stop). */
    private val tailMs: Long = 60_000,
) {
    private var lastKeptFix: Fix? = null
    private var lastMovingMs = Long.MIN_VALUE / 2
    private var lastKeptMotionMs = Long.MIN_VALUE / 2

    fun keepFix(f: Fix): Boolean {
        if ((f.speedMps ?: 0.0) >= movingSpeedMps) lastMovingMs = f.tsMs
        val last = lastKeptFix
        val keep = last == null ||
            f.tsMs - lastMovingMs <= tailMs ||
            f.tsMs - last.tsMs >= parkedEveryMs ||
            distanceM(last, f) >= moveM
        if (keep) lastKeptFix = f
        return keep
    }

    fun keepMotion(tsMs: Long): Boolean {
        val keep = tsMs - lastMovingMs <= tailMs || tsMs - lastKeptMotionMs >= parkedEveryMs
        if (keep) lastKeptMotionMs = tsMs
        return keep
    }

    companion object {
        /** Equirectangular distance; accurate to well under 1% at these short ranges. */
        fun distanceM(a: Fix, b: Fix): Double {
            val r = 6_371_008.8
            val k = PI / 180
            val x = (b.lng - a.lng) * k * cos((a.lat + b.lat) / 2 * k)
            val y = (b.lat - a.lat) * k
            return sqrt(x * x + y * y) * r
        }
    }
}
