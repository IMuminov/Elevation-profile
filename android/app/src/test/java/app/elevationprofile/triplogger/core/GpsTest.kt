package app.elevationprofile.triplogger.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GpsTest {
    private fun fix(t: Long, speed: Double?, lng: Double = -100.0, lat: Double = 40.0, acc: Double = 5.0) = Fix(
        tsMs = t, elapsedNanos = t * 1_000_000, lng = lng, lat = lat, altM = 100.0, speedMps = speed,
        bearingDeg = 90.0, hAccM = acc, vAccM = 3.0, speedAccMps = 0.3, pressureHpa = null,
    )

    @Test
    fun accelerationFromSpeeds() {
        val g = GpsAccel()
        assertNull(g.onFix(fix(10_000, 20.0)))
        val s = g.onFix(fix(11_000, 20.5))
        assertNotNull(s)
        assertEquals(0.5, s!!.accelMps2, 1e-9)
        assertEquals(10L, s.second)
    }

    @Test
    fun rejectsGlitchesGapsAndBadFixes() {
        val g = GpsAccel()
        g.onFix(fix(0, 20.0))
        assertNull("impossible accel", g.onFix(fix(1000, 30.0)))
        assertNull("gap", g.onFix(fix(5000, 30.0)))
        assertNull("poor accuracy", g.onFix(fix(6000, 30.0, acc = 50.0)))
        assertNull("previous was bad", g.onFix(fix(7000, 30.0)))
        assertNull("parked", GpsAccel().let { it.onFix(fix(0, 0.1)); it.onFix(fix(1000, 0.2)) })
    }

    @Test
    fun thinningKeepsMovingAndSamplesParked() {
        val t = Thinning()
        var kept = 0
        for (s in 0 until 60) if (t.keepFix(fix(s * 1000L, 25.0, lng = -100.0 + s * 0.0003))) kept++
        assertEquals(60, kept)
        kept = 0
        // Parked for 20 minutes after the tail.
        for (s in 60 until 1260) if (t.keepFix(fix(s * 1000L, 0.0, lng = -100.0 + 60 * 0.0003))) kept++
        assertTrue("about one per 30 s plus the tail, was $kept", kept in 60..110)
        assertTrue("moving again is kept", t.keepFix(fix(1_261_000, 5.0)))
    }

    @Test
    fun thinningKeepsMotionWhileMoving() {
        val t = Thinning()
        t.keepFix(fix(0, 20.0))
        assertTrue(t.keepMotion(500))
        assertTrue(t.keepMotion(1500))
        assertTrue(t.keepMotion(200_000))
        assertFalse(t.keepMotion(201_000))
    }

    @Test
    fun distanceIsReasonable() {
        val d = Thinning.distanceM(fix(0, 0.0, lng = -100.0, lat = 40.0), fix(0, 0.0, lng = -100.0, lat = 40.001))
        assertEquals(111.2, d, 0.5)
    }
}

class GpsTurnTest {
    private fun fix(t: Long, speed: Double, bearing: Double) = Fix(
        tsMs = t, elapsedNanos = t * 1_000_000, lng = 0.0, lat = 0.0, altM = null, speedMps = speed,
        bearingDeg = bearing, hAccM = 5.0, vAccM = null, speedAccMps = 0.3, pressureHpa = null,
    )

    @Test
    fun lateralFromTurnRate() {
        val g = GpsAccel()
        g.onFix(fix(0, 20.0, 359.0))
        val s = g.onFix(fix(1000, 20.0, 2.0))!!
        // Right turn of 3°/s at 20 m/s: 20 * 0.05236 = 1.047 m/s².
        assertEquals(1.047, s.lateralMps2!!, 0.01)
        val slow = GpsAccel().let { it.onFix(fix(0, 3.0, 10.0)); it.onFix(fix(1000, 3.5, 40.0)) }!!
        assertNull(slow.lateralMps2)
    }
}
