package app.elevationprofile.triplogger.core

import kotlin.math.sqrt

/** A 3-vector in the phone's sensor frame (m/s² for accelerations). */
data class Vec3(val x: Double, val y: Double, val z: Double) {
    operator fun plus(o: Vec3) = Vec3(x + o.x, y + o.y, z + o.z)
    operator fun minus(o: Vec3) = Vec3(x - o.x, y - o.y, z - o.z)
    operator fun times(k: Double) = Vec3(x * k, y * k, z * k)
    infix fun dot(o: Vec3) = x * o.x + y * o.y + z * o.z
    infix fun cross(o: Vec3) = Vec3(y * o.z - z * o.y, z * o.x - x * o.z, x * o.y - y * o.x)
    fun norm() = sqrt(this dot this)
    fun unit(): Vec3? = norm().let { n -> if (n > 1e-9) this * (1.0 / n) else null }

    companion object {
        val ZERO = Vec3(0.0, 0.0, 0.0)
    }
}

/**
 * One GPS fix. Coordinates are [lng, lat] like the web app; distances in metres, speed in m/s.
 * [tsMs] is the fix's UTC time; [elapsedNanos] is the monotonic clock, used for intervals.
 */
data class Fix(
    val tsMs: Long,
    val elapsedNanos: Long,
    val lng: Double,
    val lat: Double,
    val altM: Double?,
    val speedMps: Double?,
    val bearingDeg: Double?,
    val hAccM: Double?,
    val vAccM: Double?,
    val speedAccMps: Double?,
    val pressureHpa: Double?,
)

/**
 * Accelerometer data summarised over one wall-clock second.
 * [linear] and [gravity] are means in the phone frame (always present, so the server can recompute).
 * The truck-frame values (longitudinal: + forward, lateral: + right, vertical: + up) need a mount calibration
 * for the first two; they are null until the calibration is good enough, and in seconds marked [handled].
 */
data class MotionSecond(
    val tsMs: Long,
    val samples: Int,
    val linear: Vec3,
    val gravity: Vec3,
    val longitudinal: Double?,
    val lateral: Double?,
    val vertical: Double,
    val longMax: Double?,
    val longMin: Double?,
    val latAbsMax: Double?,
    val vertStd: Double,
    /** The phone was being moved (picked up, re-mounted) during this second: truck-frame values are null. */
    val handled: Boolean = false,
)

data class LogEvent(val tsMs: Long, val type: String, val detail: String)
