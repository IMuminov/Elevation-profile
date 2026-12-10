package app.elevationprofile.triplogger.core

import kotlin.math.abs

/**
 * Finds which way the truck's "forward" points in the phone frame, so accelerometer readings can be split into
 * longitudinal (braking / accelerating) and lateral (cornering) parts wherever the phone is mounted.
 *
 * Each pair is the phone's mean horizontal acceleration over a second and the GPS speed change over the same
 * second. Forward is the direction that best explains the GPS accelerations: normalize(Σ a_gps · h). The estimate is
 * reset when the phone's "up" direction moves by more than about 20° ([resetAngleCos]) (the mount was moved).
 */
class MountCalibrator(
    private val minPairs: Int = 20,
    private val minGpsAccel: Double = 0.25,
    private val minConsistency: Double = 0.5,
    private val resetAngleCos: Double = 0.940, // cos 20°: sustained cornering tilts the gravity estimate less than this
) {
    private var upRef: Vec3? = null
    private var sum = Vec3.ZERO
    private var weight = 0.0
    private var pairs = 0

    /** Number of pairs used so far. */
    val pairCount: Int get() = pairs

    /** 0..1: how consistently the phone's horizontal acceleration lines up with one axis. */
    val consistency: Double get() = if (weight > 0) sum.norm() / weight else 0.0

    fun reset() {
        upRef = null
        sum = Vec3.ZERO
        weight = 0.0
        pairs = 0
    }

    /** [horizontal]: mean horizontal acceleration (m/s², phone frame); [up]: unit up vector; [gpsAccel]: dv/dt (m/s²). */
    fun add(horizontal: Vec3, up: Vec3, gpsAccel: Double) {
        checkMount(up)
        if (abs(gpsAccel) < minGpsAccel) return
        sum += horizontal * gpsAccel
        weight += horizontal.norm() * abs(gpsAccel)
        pairs++
    }

    /** Call with every new "up" estimate: a moved mount invalidates the calibration. */
    fun checkMount(up: Vec3) {
        val ref = upRef
        if (ref == null) {
            upRef = up
        } else if ((ref dot up) < resetAngleCos) {
            reset()
            upRef = up
        }
    }

    /** Unit forward vector in the phone frame, or null while the calibration is not good enough. */
    fun forward(up: Vec3): Vec3? {
        if (pairs < minPairs || consistency < minConsistency) return null
        val horizontal = sum - up * (sum dot up)
        return horizontal.unit()
    }
}
