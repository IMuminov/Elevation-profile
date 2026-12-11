package app.elevationprofile.triplogger.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CruiseThinningTest {
    private fun fix(t: Long, speed: Double?, bearing: Double? = 90.0, pressure: Double? = null) = Fix(
        tsMs = t, elapsedNanos = t * 1_000_000, lng = -100.0, lat = 40.0, altM = 100.0, speedMps = speed,
        bearingDeg = bearing, hAccM = 4.0, vAccM = 3.0, speedAccMps = 0.3, pressureHpa = pressure,
    )

    private fun motion(t: Long, long: Double? = 0.05, lat: Double? = 0.0, handled: Boolean = false) =
        MotionSecond(t, 50, Vec3.ZERO, Vec3(0.0, 0.0, 9.81), long, lat, 0.0, null, null, null, 0.05, handled)

    /** One fix per second; returns the kept seconds. */
    private fun keptFixes(seconds: Int, speedAt: (Int) -> Double?, bearingAt: (Int) -> Double? = { 90.0 }): List<Int> {
        val c = CruiseThinning()
        return (0 until seconds).filter { c.keep(fix(it * 1000L, speedAt(it), bearingAt(it))) }
    }

    @Test
    fun steadyCruiseKeepsOneFixEvery15Seconds() {
        val kept = keptFixes(1800, { 31.8 + 0.1 * kotlin.math.sin(it / 7.0) }) // 30 min at ~71 mph, ±0.2 mph
        assertEquals(0, kept.first())
        assertTrue("kept ${kept.size}", kept.size in 115..125)
        assertTrue(kept.zipWithNext().all { (a, b) -> b - a <= 15 })
    }

    @Test
    fun speedChangesKeepAFixPerMph() {
        // Slowing from 71 to 61 mph over 60 s (0.075 m/s per second): about one fix per 1 mph step.
        val kept = keptFixes(200, { if (it < 50) 31.8 else if (it < 110) 31.8 - (it - 50) * 0.075 else 27.3 })
        val during = kept.filter { it in 51..110 }
        assertTrue("during ${during.size}", during.size in 9..11)
        assertTrue(during.zipWithNext().all { (a, b) -> b - a in 5..7 })
    }

    @Test
    fun slowTrafficCurvesGapsAndMissingSpeedKeepEverySecond() {
        assertEquals(600, keptFixes(600, { 6.0 }).size) // 13 mph crawl
        assertEquals(600, keptFixes(600, { null }).size) // no speed
        assertEquals(120, keptFixes(120, { 31.8 }, bearingAt = { 90.0 + it * 5.0 }).size) // tight curve, 5°/s
        val c = CruiseThinning()
        assertTrue(c.keep(fix(0, 31.8)))
        assertFalse(c.keep(fix(1000, 31.8)))
        assertTrue("after a GPS hole", c.keep(fix(5000, 31.8)))
        assertEquals(1L, c.dropped)
        assertEquals(10.0, CruiseThinning.headingDelta(355.0, 5.0), 1e-9)
        assertEquals(0.0, CruiseThinning.headingDelta(null, 5.0), 1e-9)
    }

    @Test
    fun motionKeepsEveryFiveSecondsPlusStrongAndHandledSeconds() {
        val m = MotionThinning()
        val kept = (0 until 60).filter { s ->
            val long = if (s == 22) -2.6 else if (s == 23) 1.1 else 0.05
            val lat = if (s == 41) 1.6 else 0.0
            m.keep(motion(s * 1000L, long, lat, handled = s == 33))
        }
        assertEquals(listOf(0, 5, 10, 15, 20, 22, 23, 28, 33, 38, 41, 46, 51, 56), kept)
        assertTrue("uncalibrated rows still kept every 5 s", MotionThinning().keep(motion(0, null, null)))
    }

    @Test
    fun pressureOncePer30Seconds() {
        val p = PressureEvery()
        val out = (0 until 65).map { p.apply(fix(it * 1000L, 31.8, pressure = 800.0)).pressureHpa }
        assertEquals(listOf(0, 30, 60), out.indices.filter { out[it] != null })
        assertEquals(null, p.apply(fix(70_000, 31.8)).pressureHpa)
    }

    @Test
    fun rateGatePassesAbout50HzFromAnyRate() {
        fun passed(periodNs: Long, jitterNs: Long = 0): Int {
            val g = RateGate()
            return (0 until (10_000_000_000L / periodNs).toInt()).count { i ->
                g.accept(i * periodNs + if (i % 2 == 0) jitterNs else -jitterNs)
            }
        }
        assertTrue("125 Hz -> ${passed(8_000_000)}", passed(8_000_000) in 490..510)
        assertTrue("200 Hz -> ${passed(5_000_000)}", passed(5_000_000) in 490..510)
        assertTrue("50 Hz with jitter -> ${passed(20_000_000, 1_500_000)}", passed(20_000_000, 1_500_000) in 495..500)
        assertEquals("a slower phone passes everything", 400, passed(25_000_000))
    }
}
