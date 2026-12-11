package app.elevationprofile.triplogger.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class EncodingTest {
    private val fix = Fix(
        tsMs = 1_765_400_000_000, elapsedNanos = 1, lng = -104.9876543, lat = 39.7391536, altM = 1609.34,
        speedMps = 31.234, bearingDeg = null, hAccM = 3.0, vAccM = null, speedAccMps = 0.25, pressureHpa = 836.123,
    )

    @Test
    fun numbersAreFixedAndPlain() {
        assertEquals("null", Json.num(null, 2))
        assertEquals("null", Json.num(Double.NaN, 2))
        assertEquals("1.5", Json.num(1.50001, 2))
        assertEquals("0", Json.num(-0.0001, 2))
        assertEquals("12000000", Json.num(1.2e7, 1))
        assertEquals("\"a\\\"b\\\\c\\n\"", Json.str("a\"b\\c\n"))
    }

    @Test
    fun pointRowIsLngLatOrder() {
        assertEquals(
            "[1765400000000,-104.9876543,39.7391536,1609.3,31.23,null,3,null,0.25,836.12]",
            BatchEncoder.pointRow(fix),
        )
    }

    @Test
    fun batchHasColumnsAndRows() {
        val m = MotionSecond(1000, 50, Vec3(0.1, 0.2, 0.3), Vec3(0.0, 0.0, 9.81), 0.5, -0.1, 0.0, 0.9, 0.1, 0.4, 0.05)
        val body = BatchEncoder.encode("dev", "b1", 5, "0.1.0", listOf(fix), listOf(m), listOf(LogEvent(7, "power_on", "")))
        assertTrue(body.startsWith("{\"v\":3,\"device\":\"dev\",\"batch\":\"b1\",\"sent_at\":5"))
        assertTrue(body.contains("\"points\":[\"ts\",\"lng\",\"lat\""))
        assertTrue(body.contains("\"motion\":[[1000,50,0.1,0.2,0.3,0,0,9.81,0.5,-0.1,0,0.9,0.1,0.4,0.05,0]]"))
        assertTrue(body.contains("\"events\":[[7,\"power_on\",\"\"]]"))
        assertTrue(body.endsWith("\"vibration\":[],\"weather\":[]}"))
        assertTrue(body.contains("\"vibration\":[\"ts\",\"n\",\"rate_hz\""))
    }

    @Test
    fun vibrationRowAndCsv() {
        val v = VibrationSummary(2000, 6000, 199.97, 0.10512, 0.01, 0.02, null, 32.5, 0.15)
        assertEquals("[2000,6000,200,0.1051,0.01,0.02,null,32.5,0.15]", BatchEncoder.vibrationRow(v))
        assertEquals(
            "ts,n,rate_hz,mag_std,band_low,band_mid,band_high,peak_hz,peak_amp\n2000,6000,200,0.1051,0.01,0.02,,32.5,0.15\n",
            Exports.vibrationCsv(listOf(v)),
        )
        assertEquals("ts,type,detail\n7,engine_label,on\n8,manual,\"a,\"\"b\"\"\"\n",
            Exports.eventsCsv(listOf(LogEvent(7, "engine_label", "on"), LogEvent(8, "manual", "a,\"b\""))))
    }

    @Test
    fun gpxSplitsSegmentsOnLongGaps() {
        val later = fix.copy(tsMs = fix.tsMs + Exports.SEGMENT_GAP_MS + 1, altM = null)
        val gpx = Exports.gpx("Trip <1>", listOf(fix, later))
        assertTrue(gpx.contains("<name>Trip &lt;1&gt;</name>"))
        assertEquals(2, Regex("<trkseg>").findAll(gpx).count())
        assertTrue(gpx.contains("<trkpt lat=\"39.7391536\" lon=\"-104.9876543\"><ele>1609.3</ele><time>2025-12-10T20:53:20Z</time></trkpt>"))
    }

    @Test
    fun csvDropsNulls() {
        val csv = Exports.pointsCsv(listOf(fix)).lines()
        assertEquals(BatchEncoder.POINT_COLUMNS.joinToString(","), csv[0])
        assertEquals("1765400000000,-104.9876543,39.7391536,1609.3,31.23,,3,,0.25,836.12", csv[1])
    }
}
