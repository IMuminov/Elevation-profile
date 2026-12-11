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
 * Driving thinning (DECISIONS 2026-12-12, checked on the 447-mile 2026-12-11 export). The MPG model needs speed, time
 * and position; at a steady highway speed most 1 s fixes repeat the last one. A fix is kept when:
 * - the truck is slower than [fullRateBelowMps] (20 mph: starts, stops, ramps keep every second),
 * - its speed differs from the last kept fix by [speedStepMps] (1 mph) or more, or its heading by [headingStepDeg],
 * - [maxGapMs] has passed since the last kept fix, or the fix follows a hole in the GPS ([holeMs]), or has no speed.
 * On the real day this kept 4,422 of 23,338 fixes; distance changed by 0.06 % and the modelled engine work by 0.4 %.
 * Decisions are immediate (no look-ahead), so nothing is held back.
 */
class CruiseThinning(
    private val fullRateBelowMps: Double = 8.9,
    private val speedStepMps: Double = 0.447,
    private val headingStepDeg: Double = 5.0,
    private val maxGapMs: Long = 15_000,
    private val holeMs: Long = 3_000,
) {
    private var lastKept: Fix? = null
    private var prevTs = Long.MIN_VALUE / 2

    var dropped = 0L
        private set

    fun keep(f: Fix): Boolean {
        val last = lastKept
        val s = f.speedMps
        val keep = last == null || s == null || last.speedMps == null || s < fullRateBelowMps ||
            abs(s - last.speedMps) >= speedStepMps ||
            headingDelta(last.bearingDeg, f.bearingDeg) >= headingStepDeg ||
            f.tsMs - last.tsMs >= maxGapMs || f.tsMs - prevTs > holeMs
        prevTs = f.tsMs
        if (keep) lastKept = f else dropped++
        return keep
    }

    companion object {
        /** Angle between two bearings (0–180°), handling 359° → 0°; 0 when either is missing. */
        fun headingDelta(a: Double?, b: Double?): Double =
            if (a == null || b == null) 0.0 else abs(((b - a + 540.0) % 360.0) - 180.0)
    }
}

/**
 * Motion rows while driving: one per [everyMs] (5 s), plus every second the web app may count as a harsh event
 * (|long| ≥ [longKeepMps2] or |lat| ≥ [latKeepMps2], below its −2.5 / +2.0 / 2.5 thresholds) and every second the
 * phone was handled. Harsh events and engine state only read the 1 s means, so the other rows add nothing.
 */
class MotionThinning(
    private val everyMs: Long = 5_000,
    private val longKeepMps2: Double = 1.0,
    private val latKeepMps2: Double = 1.5,
) {
    private var lastKeptMs = Long.MIN_VALUE / 2

    var dropped = 0L
        private set

    fun keep(m: MotionSecond): Boolean {
        val strong = abs(m.longitudinal ?: 0.0) >= longKeepMps2 || abs(m.lateral ?: 0.0) >= latKeepMps2
        val keep = strong || m.handled || m.tsMs - lastKeptMs >= everyMs
        if (keep) lastKeptMs = m.tsMs else dropped++
        return keep
    }
}

/** The barometer changes slowly: keep its reading on one fix per [everyMs] (30 s), null on the others. */
class PressureEvery(private val everyMs: Long = 30_000) {
    private var lastMs = Long.MIN_VALUE / 2

    fun apply(f: Fix): Fix {
        if (f.pressureHpa == null) return f
        if (f.tsMs - lastMs >= everyMs) {
            lastMs = f.tsMs
            return f
        }
        return f.copy(pressureHpa = null)
    }
}

/**
 * Passes accelerometer samples at about one per [periodNs] (50 Hz), whatever rate the phone delivers. Android raises
 * the rate when another app asks for more (125 Hz on the 2026-12-11 export), and the web app reads the engine state
 * from `vert_std` only at the nominal rate. A sample up to a quarter period early still counts, so 50 Hz with jitter
 * is not halved.
 */
class RateGate(private val periodNs: Long = 20_000_000L) {
    private var nextNs = Long.MIN_VALUE

    fun accept(nanos: Long): Boolean {
        val next = nextNs
        if (next != Long.MIN_VALUE && nanos < next - periodNs / 4) return false
        // Never fall more than a quarter period behind the samples, so a slow phone does not bank a burst.
        val early = periodNs / 4
        nextNs = if (next == Long.MIN_VALUE) nanos + periodNs else maxOf(next + periodNs, nanos + periodNs - early)
        return true
    }
}
