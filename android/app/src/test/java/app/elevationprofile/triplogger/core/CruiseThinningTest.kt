package app.elevationprofile.triplogger.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CruiseThinningTest {
    private fun fix(t: Long, speed: Double?, bearing: Double? = 90.0) = Fix(
        tsMs = t, elapsedNanos = t * 1_000_000, lng = -100.0, lat = 40.0, altM = 100.0, speedMps = speed,
        bearingDeg = bearing, hAccM = 4.0, vAccM = 3.0, speedAccMps = 0.3, pressureHpa = null,
    )

    private fun motion(t: Long, long: Double = 0.05) =
        MotionSecond(t, 50, Vec3.ZERO, Vec3(0.0, 0.0, 9.81), long, 0.0, 0.0, long + 0.1, long - 0.1, 0.2, 0.05)

    /** Feeds one fix and one motion row per second; returns kept (fix ts, motion ts). */
    private fun run(seconds: Int, speedAt: (Int) -> Double?, longAt: (Int) -> Double = { 0.05 }, bearingAt: (Int) -> Double = { 90.0 }):
        Pair<List<Long>, List<Long>> {
        val c = CruiseThinning()
        val fixes = ArrayList<Long>()
        val rows = ArrayList<Long>()
        for (i in 0 until seconds) {
            val t = i * 1000L
            c.addFix(fix(t, speedAt(i), bearingAt(i)))
            c.addMotion(motion(t, longAt(i)))
            fixes += c.takeFixes().map { it.tsMs }
            rows += c.takeMotion().map { it.tsMs }
        }
        c.drain()
        fixes += c.takeFixes().map { it.tsMs }
        rows += c.takeMotion().map { it.tsMs }
        return fixes to rows
    }

    @Test
    fun steadyCruiseKeepsOneRecordEveryFiveSeconds() {
        val (fixes, rows) = run(1800, { 31.8 + 0.1 * kotlin.math.sin(it / 7.0) }) // 30 min at ~71 mph, ±0.2 mph
        assertEquals("nothing lost or reordered", fixes, fixes.sorted())
        // First 30 s full rate, then about one per 5 s, last 10 s (drain) full rate.
        assertTrue("fixes ${fixes.size}", fixes.size in 370..420)
        assertTrue("motion ${rows.size}", rows.size in 370..420)
        val saving = 1800.0 / fixes.size
        assertTrue("saving $saving×", saving > 4)
        assertTrue(fixes.zipWithNext().all { (a, b) -> b - a <= 5000 })
    }

    @Test
    fun speedChangeKeepsFullRateAround() {
        // Steady, then a 3 mph slow-down at 600 s, then steady again.
        val (fixes, _) = run(1200, { if (it in 600..610) 31.8 - (it - 600) * 0.13 else if (it > 610) 30.5 else 31.8 })
        val kept = fixes.toSet()
        // Speed leaves the 1 mph band at 604 s: full rate from 10 s before that until the 30 s window is steady again.
        for (t in 594..635) assertTrue("full rate at $t s", (t * 1000L) in kept)
        assertTrue(fixes.size < 600)
    }

    @Test
    fun harshEventKeepsFullRateAround() {
        val (_, rows) = run(600, { 31.8 }, longAt = { if (it == 300) -2.0 else 0.05 })
        val kept = rows.toSet()
        for (t in 290..310) assertTrue("motion at $t s", (t * 1000L) in kept)
    }

    @Test
    fun slowTrafficCurvesAndGapsAreNotThinned() {
        assertEquals(600, run(600, { 6.0 }).first.size) // 13 mph crawl
        assertEquals(600, run(600, { 31.8 }, bearingAt = { 90.0 + it * 0.5 }).first.size) // long curve
        assertEquals(600, run(600, { null }).first.size) // no speed
        assertEquals(10.0, CruiseThinning.headingSpread(listOf(355.0, 2.0, 5.0)), 1e-9)
    }
}
