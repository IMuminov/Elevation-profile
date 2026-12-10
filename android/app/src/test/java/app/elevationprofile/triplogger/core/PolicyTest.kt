package app.elevationprofile.triplogger.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PolicyTest {
    private val delay = 10 * 60_000L

    @Test
    fun recordsWhilePoweredAndForTheDelayAfter() {
        var s = PolicyState(powered = false, lastUnplugMs = null)
        assertFalse(RecordingPolicy.shouldRecord(s, Mode.POWER, delay, 0))
        s = RecordingPolicy.onPower(s, true, 1000)
        assertTrue(RecordingPolicy.shouldRecord(s, Mode.POWER, delay, 1000))
        s = RecordingPolicy.onPower(s, false, 100_000)
        assertTrue(RecordingPolicy.shouldRecord(s, Mode.POWER, delay, 100_000 + delay - 1))
        assertFalse(RecordingPolicy.shouldRecord(s, Mode.POWER, delay, 100_000 + delay))
        assertTrue(RecordingPolicy.shouldRecord(s, Mode.ALWAYS, delay, 100_000 + delay))
    }

    @Test
    fun manualOverrideLastsUntilPowerChanges() {
        var s = PolicyState(powered = false, lastUnplugMs = null)
        s = RecordingPolicy.onOverride(s, Override.ON)
        assertTrue(RecordingPolicy.shouldRecord(s, Mode.POWER, delay, 0))
        s = RecordingPolicy.onPower(s, false, 5) // no change: override stays
        assertEquals(Override.ON, s.override)
        s = RecordingPolicy.onPower(s, true, 10)
        assertEquals(Override.NONE, s.override)
        s = RecordingPolicy.onOverride(s, Override.OFF)
        assertFalse(RecordingPolicy.shouldRecord(s, Mode.ALWAYS, delay, 20))
    }

    @Test
    fun backoffDoublesUpToHalfAnHour() {
        assertEquals(0L, Backoff.delayMs(0))
        assertEquals(60_000L, Backoff.delayMs(1))
        assertEquals(240_000L, Backoff.delayMs(3))
        assertEquals(1_800_000L, Backoff.delayMs(6))
        assertEquals(1_800_000L, Backoff.delayMs(50))
    }
}
