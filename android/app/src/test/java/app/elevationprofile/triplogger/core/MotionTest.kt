package app.elevationprofile.triplogger.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

class MotionTest {
    /**
     * A phone mounted at an arbitrary angle: truck axes (right, forward, up) expressed in the phone frame.
     * Built by rotating the identity by yaw, pitch and roll.
     */
    private class Mount(yaw: Double, pitch: Double, roll: Double) {
        private fun rz(v: Vec3, a: Double) = Vec3(v.x * cos(a) - v.y * sin(a), v.x * sin(a) + v.y * cos(a), v.z)
        private fun rx(v: Vec3, a: Double) = Vec3(v.x, v.y * cos(a) - v.z * sin(a), v.y * sin(a) + v.z * cos(a))
        private fun ry(v: Vec3, a: Double) = Vec3(v.x * cos(a) + v.z * sin(a), v.y, -v.x * sin(a) + v.z * cos(a))
        private fun rot(v: Vec3) = ry(rx(rz(v, yawA), pitchA), rollA)
        private val yawA = yaw
        private val pitchA = pitch
        private val rollA = roll
        val right = rot(Vec3(1.0, 0.0, 0.0))
        val forward = rot(Vec3(0.0, 1.0, 0.0))
        val up = rot(Vec3(0.0, 0.0, 1.0))

        /** Accelerometer reading for truck-frame acceleration (lon forward, lat right, vert up). */
        fun reading(lon: Double, lat: Double, vert: Double): Vec3 =
            up * (9.80665 + vert) + forward * lon + right * lat
    }

    /** Drives a synthetic trip: alternating acceleration and braking, with some cornering and road noise. */
    private fun drive(
        mount: Mount, seconds: Int, agg: MotionAggregator, cal: MountCalibrator, rnd: Random, useReference: Boolean = true,
    ): List<Pair<MotionSecond, Double>> {
        val out = ArrayList<Pair<MotionSecond, Double>>()
        val hz = 50
        var nanos = 1_000_000_000L
        fun lonAt(s: Int) = if ((s / 10) % 2 == 0) 0.6 else -0.8
        for (s in 0 until seconds) {
            val lon = lonAt(s)
            val lat = 0.5 * sin(s / 7.0)
            for (i in 0 until hz) {
                nanos += 20_000_000L
                val wallMs = 1_700_000_000_000L + s * 1000L + i * 20L
                val noise = Vec3(rnd.nextDouble(-0.3, 0.3), rnd.nextDouble(-0.3, 0.3), rnd.nextDouble(-0.3, 0.3))
                val done = agg.onSample(nanos, wallMs, mount.reading(lon, lat, 0.0) + noise)
                // A finished second is emitted by the first sample of the next one.
                if (done != null) out.add(done to lonAt(s - 1))
            }
            // GPS reports the speed change of the second that just finished.
            val sec = 1_700_000_000L + s
            agg.horizontalAt(sec - 1)?.let { h -> cal.add(h.horizontal, h.up, lonAt(s - 1)) }
            // GPS's view of the truck acceleration (slightly wrong, as real GPS is).
            if (useReference) agg.setReference(lonAt(s) * 0.95, 0.5 * sin(s / 7.0) * 0.9, nanos)
        }
        return out
    }

    @Test
    fun learnsForwardForATiltedMount() {
        val mount = Mount(yaw = 1.1, pitch = 0.6, roll = -0.4)
        val cal = MountCalibrator()
        val agg = MotionAggregator(cal)
        val seconds = drive(mount, 240, agg, cal, Random(1))
        val fwd = cal.forward(mount.up)
        assertNotNull(fwd)
        assertTrue("forward close to truth", (fwd!! dot mount.forward) > 0.98)
        val late = seconds.takeLast(60)
        for ((m, truth) in late) {
            assertNotNull(m.longitudinal)
            assertEquals(truth, m.longitudinal!!, 0.2)
        }
    }

    @Test
    fun withoutGpsReferenceSustainedAccelerationLeaksIntoGravity() {
        val mount = Mount(yaw = 1.1, pitch = 0.6, roll = -0.4)
        val cal = MountCalibrator()
        val agg = MotionAggregator(cal)
        val late = drive(mount, 240, agg, cal, Random(3), useReference = false).takeLast(60)
        val worst = late.maxOf { (m, truth) -> kotlin.math.abs((m.longitudinal ?: 0.0) - truth) }
        assertTrue("documents why the reference exists, worst error $worst", worst > 0.25)
    }

    @Test
    fun noTruckFrameValuesBeforeCalibration() {
        val mount = Mount(0.3, 0.2, 0.1)
        val cal = MountCalibrator()
        val agg = MotionAggregator(cal)
        val first = drive(mount, 5, agg, cal, Random(2))
        assertTrue(first.isNotEmpty())
        assertNull(first.first().first.longitudinal)
        assertEquals(50, first.first().first.samples)
    }

    @Test
    fun movingTheMountResetsCalibration() {
        val cal = MountCalibrator(minPairs = 1)
        val up = Vec3(0.0, 0.0, 1.0)
        cal.add(Vec3(0.0, 1.0, 0.0), up, 1.0)
        assertNotNull(cal.forward(up))
        cal.checkMount(Vec3(0.0, 1.0, 0.0))
        assertEquals(0, cal.pairCount)
        assertNull(cal.forward(Vec3(0.0, 1.0, 0.0)))
    }

    @Test
    fun verticalStdMeasuresBumps() {
        val cal = MountCalibrator()
        val agg = MotionAggregator(cal)
        var done: MotionSecond? = null
        for (i in 0 until 100) {
            val bump = if (i % 2 == 0) 1.0 else -1.0
            done = agg.onSample(1_000_000_000L + i * 20_000_000L, 1000L + i * 20L, Vec3(0.0, 0.0, 9.81 + bump)) ?: done
        }
        assertNotNull(done)
        assertTrue(done!!.vertStd > 0.8)
    }

    /** Feeds [seconds] of 50 Hz samples from [reading] (time in s → raw vector); returns the finished seconds. */
    private fun feed(agg: MotionAggregator, seconds: Int, reading: (Double) -> Vec3): List<MotionSecond> {
        val out = ArrayList<MotionSecond>()
        for (i in 0 until seconds * 50) {
            val t = i / 50.0
            agg.onSample(1_000_000_000L + i * 20_000_000L, 1_700_000_000_000L + i * 20L, reading(t))?.let { out.add(it) }
        }
        return out
    }

    @Test
    fun pickingUpThePhoneIsFlaggedAndGravityRecoversFast() {
        val agg = MotionAggregator(MountCalibrator())
        // Flat for 20 s, rotated 90° about x over 1 s (z-up → y-up), then still again.
        val out = feed(agg, 45) { t ->
            val a = (((t - 20.0) / 1.0).coerceIn(0.0, 1.0)) * Math.PI / 2
            Vec3(0.0, 9.80665 * sin(a), 9.80665 * cos(a))
        }
        val handled = out.filter { it.handled }.map { (it.tsMs - 1_700_000_000_000L) / 1000 }
        assertTrue("handled seconds $handled", handled.isNotEmpty() && handled.all { it in 19..25 })
        assertTrue(out.take(19).none { it.handled })
        for (m in out.filter { (it.tsMs - 1_700_000_000_000L) / 1000 >= 26 }) {
            assertTrue("gravity points along y at ${m.tsMs}", m.gravity.y > 9.6)
            assertEquals(0.0, m.vertical, 0.1)
            assertNull(m.longitudinal)
        }
    }

    @Test
    fun hardBrakingIsNotHandling() {
        val agg = MotionAggregator(MountCalibrator())
        // A truck stopping at 3.5 m/s² for 8 s, phone flat, uncalibrated, with road noise.
        val rnd = Random(4)
        val out = feed(agg, 40) { t ->
            val brake = if (t in 15.0..23.0) -3.5 else 0.0
            Vec3(brake + rnd.nextDouble(-0.5, 0.5), rnd.nextDouble(-0.5, 0.5), 9.80665 + rnd.nextDouble(-1.0, 1.0))
        }
        assertTrue(out.none { it.handled })
    }
}
