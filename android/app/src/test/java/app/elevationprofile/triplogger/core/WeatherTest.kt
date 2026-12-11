package app.elevationprofile.triplogger.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WeatherTest {
    private val min = 60_000L

    /** The shape Open-Meteo answers with for `current=…&timeformat=unixtime`. */
    private val answer = """
        {"latitude":35.25,"longitude":-101.85,"generationtime_ms":0.06,"utc_offset_seconds":0,"timezone":"GMT",
         "timezone_abbreviation":"GMT","elevation":1099.0,
         "current_units":{"time":"unixtime","interval":"seconds","temperature_2m":"°C","wind_speed_10m":"m/s"},
         "current":{"time":1765400400,"interval":900,"temperature_2m":-3.4,"relative_humidity_2m":71,
           "surface_pressure":887.6,"wind_speed_10m":9.25,"wind_direction_10m":315,"wind_gusts_10m":15.1,
           "precipitation":0.2,"rain":0.0,"snowfall":0.14,"weather_code":71}}
    """.trimIndent()

    @Test
    fun dueEvery15MinutesWithRetryPause() {
        assertTrue(WeatherPolicy.due(0, null, null))
        assertFalse(WeatherPolicy.due(14 * min, 0, 0))
        assertTrue(WeatherPolicy.due(15 * min, 0, 0))
        // failed at 15: not again until 17
        assertFalse(WeatherPolicy.due(16 * min, 0, 15 * min))
        assertTrue(WeatherPolicy.due(17 * min, 0, 15 * min))
        // a clock set back never stalls it
        assertTrue(WeatherPolicy.due(5 * min, 60 * min, 60 * min))
    }

    @Test
    fun cellIsTheCentreOfATenthDegree() {
        assertEquals(-101.85 to 35.25, WeatherPolicy.cell(-101.8123, 35.2987))
        assertEquals(0.05 to -0.05, WeatherPolicy.cell(0.0, -0.01))
    }

    @Test
    fun urlCarriesOnlyTheCell() {
        val u = WeatherPolicy.url(-101.85, 35.25)
        assertTrue(u.startsWith("https://api.open-meteo.com/v1/forecast?latitude=35.25&longitude=-101.85&current="))
        assertTrue(u.contains("wind_speed_unit=ms") && u.contains("timeformat=unixtime") && u.contains("timezone=GMT"))
        assertTrue(u.contains("surface_pressure") && u.contains("snowfall"))
    }

    @Test
    fun parsesTheCurrentBlock() {
        val w = WeatherPolicy.parse(answer, 1_765_400_999_000, -101.85, 35.25)
        assertNotNull(w)
        w!!
        assertEquals(1_765_400_999_000, w.tsMs)
        assertEquals(1_765_400_400_000, w.validMs)
        assertEquals(900, w.intervalS)
        assertEquals(-101.85, w.lng, 0.0)
        assertEquals(-3.4, w.tempC!!, 1e-9)
        assertEquals(71.0, w.rhPct!!, 1e-9)
        assertEquals(887.6, w.pressureHpa!!, 1e-9)
        assertEquals(9.25, w.windMps!!, 1e-9)
        assertEquals(315.0, w.windDirDeg!!, 1e-9)
        assertEquals(15.1, w.gustMps!!, 1e-9)
        assertEquals(0.2, w.precipMm!!, 1e-9)
        assertEquals(0.14, w.snowCm!!, 1e-9)
        assertEquals(71, w.code)
    }

    @Test
    fun errorsAndJunkGiveNull() {
        assertNull(WeatherPolicy.parse("""{"reason":"Daily API request limit exceeded.","error":true}""", 0, 0.0, 0.0))
        assertNull(WeatherPolicy.parse("<html>", 0, 0.0, 0.0))
        assertNull(WeatherPolicy.parse("""{"current":{"time":1}}""", 0, 0.0, 0.0))
    }

    @Test
    fun missingValuesStayNull() {
        val w = WeatherPolicy.parse("""{"current":{"temperature_2m":4.5,"wind_speed_10m":null}}""", 7, 1.0, 2.0)!!
        assertEquals(4.5, w.tempC!!, 0.0)
        assertNull(w.windMps)
        assertNull(w.validMs)
        assertNull(w.code)
    }

    @Test
    fun jsonReaderHandlesTheBasics() {
        val v = JsonReader.parse("""{"a":[1,-2.5e2,true,false,null],"b":"x\"yé\n","c":{}}""") as Map<*, *>
        assertEquals(listOf(1.0, -250.0, true, false, null), v["a"])
        assertEquals("x\"yé\n", v["b"])
        assertEquals(emptyMap<String, Any?>(), v["c"])
        assertTrue(runCatching { JsonReader.parse("{\"a\":1") }.isFailure)
        assertTrue(runCatching { JsonReader.parse("[1,]") }.isFailure)
        assertTrue(runCatching { JsonReader.parse("{} x") }.isFailure)
    }

    @Test
    fun weatherRowAndBatch() {
        val w = WeatherPolicy.parse(answer, 1_765_400_999_000, -101.85, 35.25)!!
        assertEquals(
            "[1765400999000,1765400400000,900,-101.85,35.25,-3.4,71,887.6,9.25,315,15.1,0.2,0,0.14,71]",
            BatchEncoder.weatherRow(w),
        )
        val v3 = BatchEncoder.encode("dev", "b", 1, "0.3.0", emptyList(), emptyList(), emptyList(), emptyList(), listOf(w))
        assertTrue(v3.startsWith("{\"v\":3,"))
        assertTrue(v3.contains("\"weather\":[\"ts\",\"valid_ts\",\"interval_s\",\"lng\",\"lat\""))
        assertTrue(v3.endsWith("\"weather\":[[1765400999000,1765400400000,900,-101.85,35.25,-3.4,71,887.6,9.25,315,15.1,0.2,0,0.14,71]]}"))
        // without weather (a receiver older than v3): version 2 and no weather key at all
        val v2 = BatchEncoder.encode("dev", "b", 1, "0.3.0", emptyList(), emptyList(), emptyList(), emptyList(), null)
        assertTrue(v2.startsWith("{\"v\":2,"))
        assertFalse(v2.contains("weather"))
    }

    @Test
    fun weatherCsvHasHeaderAndBlanksForNull() {
        val w = WeatherPolicy.parse("""{"current":{"temperature_2m":4.5}}""", 7, 1.0, 2.0)!!
        assertEquals(
            BatchEncoder.WEATHER_COLUMNS.joinToString(",") + "\n7,,,1,2,4.5,,,,,,,,,\n",
            Exports.weatherCsv(listOf(w)),
        )
    }
}
