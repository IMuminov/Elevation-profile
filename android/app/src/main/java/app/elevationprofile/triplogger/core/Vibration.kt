package app.elevationprofile.triplogger.core

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * One window (30 s) of fast accelerometer data while the truck is stationary: is the engine running? (Part 1.6)
 * A DD15 idling at 600–700 rpm fires 3 times per revolution (6 cylinders, 4-stroke), so about 30–35 Hz.
 *
 * - [magStd]: standard deviation of |a| (m/s²) over the window, the simplest "is it shaking" number.
 * - [bandLow] / [bandMid] / [bandHigh]: RMS of |a| in 2–10, 10–25 and 25–45 Hz (m/s²). Firing lands in the high band;
 *   people moving in the cab and wind land in the low band.
 * - [peakHz] / [peakAmp]: the strongest frequency between 5 Hz and 0.45 × the sample rate (at most 95 Hz), and its
 *   amplitude (m/s²). At idle this should read the firing frequency, i.e. rpm / 20.
 */
data class VibrationSummary(
    val tsMs: Long,
    val samples: Int,
    val rateHz: Double,
    val magStd: Double,
    val bandLow: Double?,
    val bandMid: Double?,
    val bandHigh: Double?,
    val peakHz: Double?,
    val peakAmp: Double?,
)

/** Collects raw accelerometer samples and summarises them. Pure: unit-tested with synthetic signals. */
class VibrationWindow(private val maxSamples: Int = 12_000) {
    private val mags = DoubleArray(maxSamples)
    private var n = 0
    private var firstNanos = 0L
    private var lastNanos = 0L

    val size get() = n

    fun add(nanos: Long, x: Double, y: Double, z: Double) {
        if (n >= maxSamples) return
        if (n == 0) firstNanos = nanos
        lastNanos = nanos
        mags[n++] = sqrt(x * x + y * y + z * z)
    }

    fun clear() {
        n = 0
    }

    /** Summarises the samples so far and starts a new window. Null when there were too few samples to say anything. */
    fun finish(tsMs: Long): VibrationSummary? {
        val count = n
        val spanS = (lastNanos - firstNanos) / 1e9
        n = 0
        if (count < MIN_SAMPLES || spanS <= 0) return null
        val rate = (count - 1) / spanS
        val x = mags.copyOf(count)
        val mean = x.average()
        for (i in x.indices) x[i] -= mean
        val std = sqrt(x.sumOf { it * it } / count)
        val nyq = rate / 2
        fun band(lo: Double, hi: Double): Double? = if (hi > nyq) null else bandRms(x, rate, lo, hi)
        var peakHz: Double? = null
        var peakAmp = 0.0
        var f = 5.0
        val top = minOf(95.0, rate * 0.45)
        while (f <= top) {
            val a = goertzelAmp(x, rate, f)
            if (a > peakAmp) {
                peakAmp = a
                peakHz = f
            }
            f += 0.5
        }
        return VibrationSummary(
            tsMs = tsMs, samples = count, rateHz = rate, magStd = std,
            bandLow = band(2.0, 10.0), bandMid = band(10.0, 25.0), bandHigh = band(25.0, 45.0),
            peakHz = peakHz, peakAmp = if (peakHz == null) null else peakAmp,
        )
    }

    companion object {
        const val MIN_SAMPLES = 200

        /**
         * RMS of [x] after a band-pass between [lo] and [hi]: two identical 2nd-order sections (RBJ cookbook, 0 dB peak
         * gain) in series, so a neighbouring band leaks in at about a quarter of its level rather than half.
         */
        fun bandRms(x: DoubleArray, rate: Double, lo: Double, hi: Double): Double {
            val f0 = sqrt(lo * hi)
            val q = f0 / (hi - lo)
            val w0 = 2 * PI * f0 / rate
            val alpha = sin(w0) / (2 * q)
            val a0 = 1 + alpha
            val b0 = alpha / a0
            val b2 = -alpha / a0
            val a1 = -2 * cos(w0) / a0
            val a2 = (1 - alpha) / a0
            val s1 = DoubleArray(4) // x1, x2, y1, y2 of each section
            val s2 = DoubleArray(4)
            fun section(st: DoubleArray, v: Double): Double {
                val y = b0 * v + b2 * st[1] - a1 * st[2] - a2 * st[3]
                st[1] = st[0]; st[0] = v; st[3] = st[2]; st[2] = y
                return y
            }
            var sum = 0.0
            val skip = minOf(x.size / 10, (rate / 2).toInt()) // let the filter settle
            for (i in x.indices) {
                val y = section(s2, section(s1, x[i]))
                if (i >= skip) sum += y * y
            }
            return sqrt(sum / max(1, x.size - skip))
        }

        /** Amplitude of the [f] Hz component of [x] (a sine of amplitude A reads ≈ A). */
        fun goertzelAmp(x: DoubleArray, rate: Double, f: Double): Double {
            val w = 2 * PI * f / rate
            val c = 2 * cos(w)
            var s1 = 0.0
            var s2 = 0.0
            for (v in x) {
                val s = v + c * s1 - s2
                s2 = s1
                s1 = s
            }
            val power = s1 * s1 + s2 * s2 - c * s1 * s2
            return 2 * sqrt(max(0.0, power)) / x.size
        }
    }
}

/**
 * "Stationary" for the vibration detector: no GPS fix at or above [movingMps] for [afterMs]. No fixes at all
 * (garage, GPS off) also counts as stationary once [afterMs] has passed.
 */
class StationaryClock(private val movingMps: Double = 0.5, private val afterMs: Long = 60_000, startMs: Long) {
    private var lastMovingMs = startMs

    fun onFix(tsMs: Long, speedMps: Double?) {
        if ((speedMps ?: 0.0) >= movingMps) lastMovingMs = maxOf(lastMovingMs, tsMs)
    }

    fun stationary(nowMs: Long): Boolean = nowMs - lastMovingMs > afterMs
}
