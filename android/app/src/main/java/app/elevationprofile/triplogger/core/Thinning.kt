package app.elevationprofile.triplogger.core

import kotlin.math.PI
import kotlin.math.abs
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

/**
 * Steady-cruise thinning (Part 1.3). While the truck has held its speed within [spreadMps] (1 mph) and its heading
 * within [headingSpreadDeg] for [steadyMs] (30 s), keep only one GPS fix and one motion row every [everyMs] (5 s).
 * Full rate is always kept around a change: decisions are delayed by [guardMs], and a record is thinned only if the
 * steady window also holds for [guardMs] after it and no harsh motion (|long| > [harshMps2]) falls within [guardMs].
 * Stops are never thinned here (speed under [minSpeedMps]); [Thinning] handles parked time.
 *
 * Records come out in order, [guardMs] + [lagMs] late; [drain] releases everything (call it when recording stops).
 */
class CruiseThinning(
    private val steadyMs: Long = 30_000,
    private val spreadMps: Double = 0.447,
    private val headingSpreadDeg: Double = 10.0,
    private val minSpeedMps: Double = 8.9,
    private val everyMs: Long = 5_000,
    private val guardMs: Long = 10_000,
    private val harshMps2: Double = 1.5,
    private val maxGapMs: Long = 3_000,
    /** Extra delay so a motion second (stamped at its start, emitted about 1 s later) is seen before nearby records go. */
    private val lagMs: Long = 2_000,
) {
    private val pendingFixes = ArrayDeque<Fix>()
    private val pendingMotion = ArrayDeque<MotionSecond>()
    private val history = ArrayDeque<Fix>()
    private val harsh = ArrayDeque<Long>()
    private var newestMs = Long.MIN_VALUE
    private var lastKeptFixMs = Long.MIN_VALUE / 2
    private var lastKeptMotionMs = Long.MIN_VALUE / 2

    /** Released records, in order. The caller takes them with [takeFixes] / [takeMotion]. */
    private val outFixes = ArrayList<Fix>()
    private val outMotion = ArrayList<MotionSecond>()

    var droppedFixes = 0L
        private set
    var droppedMotion = 0L
        private set

    fun addFix(f: Fix) {
        pendingFixes.addLast(f)
        history.addLast(f)
        newestMs = maxOf(newestMs, f.tsMs)
        release(false)
    }

    fun addMotion(m: MotionSecond) {
        if (isHarsh(m)) harsh.addLast(m.tsMs)
        pendingMotion.addLast(m)
        newestMs = maxOf(newestMs, m.tsMs)
        release(false)
    }

    fun drain() = release(true)

    fun takeFixes(): List<Fix> = ArrayList(outFixes).also { outFixes.clear() }
    fun takeMotion(): List<MotionSecond> = ArrayList(outMotion).also { outMotion.clear() }

    private fun isHarsh(m: MotionSecond): Boolean {
        val hi = m.longMax ?: m.longitudinal
        val lo = m.longMin ?: m.longitudinal
        return (hi != null && abs(hi) > harshMps2) || (lo != null && abs(lo) > harshMps2)
    }

    private fun release(all: Boolean) {
        val limit = if (all) Long.MAX_VALUE else newestMs - guardMs - lagMs
        while (pendingFixes.isNotEmpty() && pendingFixes.first().tsMs <= limit) {
            val f = pendingFixes.removeFirst()
            if (!all && steady(f.tsMs) && f.tsMs - lastKeptFixMs < everyMs) {
                droppedFixes++
            } else {
                lastKeptFixMs = f.tsMs
                outFixes.add(f)
            }
        }
        while (pendingMotion.isNotEmpty() && pendingMotion.first().tsMs <= limit) {
            val m = pendingMotion.removeFirst()
            if (!all && steady(m.tsMs) && m.tsMs - lastKeptMotionMs < everyMs) {
                droppedMotion++
            } else {
                lastKeptMotionMs = m.tsMs
                outMotion.add(m)
            }
        }
        val keepFrom = (if (all) newestMs else limit) - steadyMs - guardMs
        while (history.isNotEmpty() && history.first().tsMs < keepFrom) history.removeFirst()
        while (harsh.isNotEmpty() && harsh.first() < keepFrom) harsh.removeFirst()
    }

    /** True when every fix in [t − steadyMs, t + guardMs] is fast, steady and unbroken, and no harsh motion is near. */
    private fun steady(t: Long): Boolean {
        val from = t - steadyMs
        val to = t + guardMs
        if (harsh.any { it in (t - guardMs)..(t + guardMs) }) return false
        var first: Long? = null
        var prev = Long.MIN_VALUE
        var lo = Double.MAX_VALUE
        var hi = -Double.MAX_VALUE
        val bearings = ArrayList<Double>()
        for (f in history) {
            if (f.tsMs < from) continue
            if (f.tsMs > to) break
            val s = f.speedMps ?: return false
            if (s < minSpeedMps) return false
            if (first == null) first = f.tsMs else if (f.tsMs - prev > maxGapMs) return false
            prev = f.tsMs
            lo = minOf(lo, s)
            hi = maxOf(hi, s)
            if (hi - lo >= spreadMps) return false
            f.bearingDeg?.let { bearings.add(it) }
        }
        if (first == null || first - from > maxGapMs || to - prev > maxGapMs) return false
        return headingSpread(bearings) < headingSpreadDeg
    }

    companion object {
        /** Largest angular distance of any bearing from the first one (handles the 359°→0° wrap). */
        fun headingSpread(bearings: List<Double>): Double {
            if (bearings.isEmpty()) return 0.0
            val ref = bearings[0]
            var lo = 0.0
            var hi = 0.0
            for (b in bearings) {
                val d = ((b - ref + 540.0) % 360.0) - 180.0
                lo = minOf(lo, d)
                hi = maxOf(hi, d)
            }
            return hi - lo
        }
    }
}
