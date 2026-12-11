package app.elevationprofile.triplogger.core

import kotlin.math.abs
import kotlin.math.max

/**
 * Truck-frame acceleration from consecutive GPS fixes, with the wall-clock second it belongs to.
 * [accelMps2]: dv/dt (+ forward). [lateralMps2]: v·dθ/dt (+ right, i.e. turning right), null when slow or no bearing.
 */
data class GpsAccelSample(val second: Long, val accelMps2: Double, val lateralMps2: Double?)

/** Derives dv/dt from consecutive good GPS fixes. Pure; feed every fix in order. */
class GpsAccel(
    private val maxHAccM: Double = 20.0,
    private val maxSpeedAccMps: Double = 1.0,
    private val minSpeedMps: Double = 2.0,
    private val minDtS: Double = 0.5,
    private val maxDtS: Double = 2.5,
    /** A loaded truck cannot do more than this; anything larger is a GPS glitch. */
    private val maxAbsAccel: Double = 4.0,
    /** Below this the GPS bearing is too noisy for a turn rate. */
    private val minTurnSpeedMps: Double = 5.0,
) {
    private var prev: Fix? = null

    fun onFix(fix: Fix): GpsAccelSample? {
        val p = prev
        val good = isGood(fix)
        prev = if (good) fix else null
        if (p == null || !good) return null
        val dt = (fix.elapsedNanos - p.elapsedNanos) / 1e9
        if (dt < minDtS || dt > maxDtS) return null
        val v1 = p.speedMps ?: return null
        val v2 = fix.speedMps ?: return null
        if (max(v1, v2) < minSpeedMps) return null
        val a = (v2 - v1) / dt
        if (abs(a) > maxAbsAccel) return null
        val midMs = (p.tsMs + fix.tsMs) / 2
        return GpsAccelSample(Math.floorDiv(midMs, 1000L), a, lateral(p, fix, dt))
    }

    private fun lateral(p: Fix, f: Fix, dt: Double): Double? {
        val b1 = p.bearingDeg ?: return null
        val b2 = f.bearingDeg ?: return null
        val v = ((p.speedMps ?: 0.0) + (f.speedMps ?: 0.0)) / 2
        if (v < minTurnSpeedMps) return null
        var d = b2 - b1
        while (d > 180) d -= 360
        while (d < -180) d += 360
        val lat = v * Math.toRadians(d) / dt
        return if (abs(lat) > maxAbsAccel) null else lat
    }

    private fun isGood(f: Fix): Boolean {
        val h = f.hAccM
        if (f.speedMps == null || h == null || h > maxHAccM) return false
        val s = f.speedAccMps
        return s == null || s <= maxSpeedAccMps
    }
}
