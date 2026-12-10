package app.elevationprofile.triplogger.core

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Turns raw accelerometer samples (which include gravity) into one [MotionSecond] per wall-clock second.
 * Gravity is a low-pass of the raw signal with time constant [gravityTauS]; "up" is its direction.
 *
 * A plain low-pass would slowly absorb a sustained acceleration (a long climb up to speed, a long curve) into "gravity"
 * and under-read it. Once the mount is calibrated, the latest GPS-measured truck acceleration ([setReference]) is
 * removed from the signal before it enters the low-pass, so only the error of that reference leaks in.
 */
class MotionAggregator(
    private val calibrator: MountCalibrator,
    private val gravityTauS: Double = 10.0,
    private val historySeconds: Int = 10,
    private val referenceMaxAgeNs: Long = 3_000_000_000L,
) {
    /** Mean horizontal acceleration and up vector of a finished second, kept briefly for calibration pairing. */
    data class Horizontal(val horizontal: Vec3, val up: Vec3)

    private var gravity: Vec3? = null
    private var lastNanos = 0L
    private var refLon = 0.0
    private var refLat = 0.0
    private var refNanos = Long.MIN_VALUE / 2
    private var bucket = Long.MIN_VALUE
    private val history = LinkedHashMap<Long, Horizontal>()

    private var n = 0
    private var linSum = Vec3.ZERO
    private var gravSum = Vec3.ZERO
    private var horizSum = Vec3.ZERO
    private var vertSum = 0.0
    private var vertSq = 0.0
    private var calibrated = 0
    private var longSum = 0.0
    private var latSum = 0.0
    private var longMax = Double.NEGATIVE_INFINITY
    private var longMin = Double.POSITIVE_INFINITY
    private var latAbsMax = 0.0

    /**
     * Add one sample. [nanos] is the sensor timestamp (monotonic), [wallMs] its wall-clock time.
     * Returns the previous second when this sample starts a new one.
     */
    fun onSample(nanos: Long, wallMs: Long, raw: Vec3): MotionSecond? {
        val g0 = gravity
        val g = if (g0 == null || nanos <= lastNanos) {
            g0 ?: raw
        } else {
            val dt = (nanos - lastNanos) / 1e9
            if (dt > 5.0) raw else g0 + (gravityInput(g0, raw, nanos) - g0) * (dt / (gravityTauS + dt))
        }
        gravity = g
        lastNanos = nanos

        val sec = Math.floorDiv(wallMs, 1000L)
        val done = if (sec != bucket) finish() else null
        bucket = sec

        val up = g.unit() ?: return done
        calibrator.checkMount(up)
        val linear = raw - g
        val vertical = linear dot up
        val horizontal = linear - up * vertical
        n++
        linSum += linear
        gravSum += g
        horizSum += horizontal
        vertSum += vertical
        vertSq += vertical * vertical
        val fwd = calibrator.forward(up)
        if (fwd != null) {
            val right = fwd cross up
            val lon = horizontal dot fwd
            val lat = horizontal dot right
            calibrated++
            longSum += lon
            latSum += lat
            longMax = max(longMax, lon)
            longMin = min(longMin, lon)
            latAbsMax = max(latAbsMax, abs(lat))
        }
        return done
    }

    /** The truck's latest GPS-measured acceleration: [lon] forward, [lat] right (m/s²), measured at [nanos]. */
    fun setReference(lon: Double, lat: Double, nanos: Long) {
        refLon = lon
        refLat = lat
        refNanos = nanos
    }

    /** The raw sample minus the known truck acceleration, when the mount is calibrated and the reference is fresh. */
    private fun gravityInput(g: Vec3, raw: Vec3, nanos: Long): Vec3 {
        if (nanos - refNanos > referenceMaxAgeNs) return raw
        val up = g.unit() ?: return raw
        val fwd = calibrator.forward(up) ?: return raw
        val right = fwd cross up
        return raw - fwd * refLon - right * refLat
    }

    /** Mean horizontal acceleration of a recent finished second (for pairing with a GPS acceleration). */
    fun horizontalAt(second: Long): Horizontal? = history[second]

    /** Emit the second in progress (e.g. when recording stops). */
    fun flush(): MotionSecond? = finish().also { bucket = Long.MIN_VALUE }

    private fun finish(): MotionSecond? {
        if (n == 0 || bucket == Long.MIN_VALUE) {
            clear()
            return null
        }
        val k = 1.0 / n
        val meanGrav = gravSum * k
        val up = meanGrav.unit() ?: Vec3(0.0, 0.0, 1.0)
        history[bucket] = Horizontal(horizSum * k, up)
        while (history.size > historySeconds) history.remove(history.keys.first())
        val vMean = vertSum * k
        val allCal = calibrated == n
        val out = MotionSecond(
            tsMs = bucket * 1000L,
            samples = n,
            linear = linSum * k,
            gravity = meanGrav,
            longitudinal = if (allCal) longSum * k else null,
            lateral = if (allCal) latSum * k else null,
            vertical = vMean,
            longMax = if (allCal) longMax else null,
            longMin = if (allCal) longMin else null,
            latAbsMax = if (allCal) latAbsMax else null,
            vertStd = sqrt(max(0.0, vertSq * k - vMean * vMean)),
        )
        clear()
        return out
    }

    private fun clear() {
        n = 0
        linSum = Vec3.ZERO
        gravSum = Vec3.ZERO
        horizSum = Vec3.ZERO
        vertSum = 0.0
        vertSq = 0.0
        calibrated = 0
        longSum = 0.0
        latSum = 0.0
        longMax = Double.NEGATIVE_INFINITY
        longMin = Double.POSITIVE_INFINITY
        latAbsMax = 0.0
    }
}
