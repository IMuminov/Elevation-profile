package app.elevationprofile.triplogger.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Random
import kotlin.math.PI
import kotlin.math.sin

class VibrationTest {
    /** 30 s at [rate] Hz: gravity on z, plus a sine of [amp] m/s² at [hz] on z, plus white noise. */
    private fun window(rate: Double, hz: Double, amp: Double, noise: Double, seed: Long = 1): VibrationSummary? {
        val w = VibrationWindow()
        val r = Random(seed)
        val n = (rate * 30).toInt()
        for (i in 0 until n) {
            val t = i / rate
            val z = 9.81 + amp * sin(2 * PI * hz * t) + noise * r.nextGaussian()
            w.add((t * 1e9).toLong(), noise * r.nextGaussian(), noise * r.nextGaussian(), z)
        }
        return w.finish(1000)
    }

    @Test
    fun idlingEngineShowsFiringFrequency() {
        val v = window(200.0, 32.5, 0.15, 0.01)!!
        assertEquals(200.0, v.rateHz, 0.5)
        assertEquals(32.5, v.peakHz!!, 0.6)
        assertEquals(0.15, v.peakAmp!!, 0.02)
        assertTrue("high band dominates", v.bandHigh!! > 3 * v.bandLow!! && v.bandHigh!! > 3 * v.bandMid!!)
        assertTrue(v.magStd > 0.09)
    }

    @Test
    fun engineOffIsQuiet() {
        val on = window(200.0, 32.5, 0.15, 0.01)!!
        val off = window(200.0, 32.5, 0.0, 0.01)!!
        assertTrue(off.magStd < on.magStd / 5)
        assertTrue(off.bandHigh!! < on.bandHigh!! / 5)
    }

    @Test
    fun slowPhoneSkipsBandsItCannotSee() {
        val v = window(50.0, 12.0, 0.1, 0.005)!!
        assertNull("25–45 Hz is beyond 25 Hz Nyquist", v.bandHigh)
        assertNotNull(v.bandMid)
        assertEquals(12.0, v.peakHz!!, 0.6)
    }

    @Test
    fun tooFewSamplesGiveNothing() {
        val w = VibrationWindow()
        for (i in 0 until 50) w.add(i * 5_000_000L, 0.0, 0.0, 9.81)
        assertNull(w.finish(0))
        assertEquals(0, w.size)
    }

    @Test
    fun stationaryAfterAMinuteWithoutMovement() {
        val c = StationaryClock(startMs = 0)
        assertFalse(c.stationary(30_000))
        assertTrue(c.stationary(61_000))
        c.onFix(100_000, 10.0)
        assertFalse(c.stationary(150_000))
        c.onFix(151_000, 0.2)
        assertTrue(c.stationary(160_001))
    }
}
