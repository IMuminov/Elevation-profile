package app.elevationprofile.triplogger.core

enum class Mode { POWER, ALWAYS }

/** A manual Start/Stop from the app; it lasts until the next plug-in or unplug. */
enum class Override { NONE, ON, OFF }

data class PolicyState(
    val powered: Boolean,
    val lastUnplugMs: Long?,
    val override: Override = Override.NONE,
)

/** Decides when to record. Pure. */
object RecordingPolicy {
    fun onPower(s: PolicyState, powered: Boolean, nowMs: Long): PolicyState {
        if (powered == s.powered) return s
        return PolicyState(
            powered = powered,
            lastUnplugMs = if (!powered) nowMs else s.lastUnplugMs,
            override = Override.NONE,
        )
    }

    fun onOverride(s: PolicyState, o: Override): PolicyState = s.copy(override = o)

    fun shouldRecord(s: PolicyState, mode: Mode, stopDelayMs: Long, nowMs: Long): Boolean = when (s.override) {
        Override.ON -> true
        Override.OFF -> false
        Override.NONE -> when (mode) {
            Mode.ALWAYS -> true
            Mode.POWER -> s.powered || (s.lastUnplugMs != null && nowMs - s.lastUnplugMs < stopDelayMs)
        }
    }
}

/** Retry delay after [failures] consecutive failed uploads: 1, 2, 4 … minutes, at most 30. */
object Backoff {
    fun delayMs(failures: Int): Long {
        if (failures <= 0) return 0
        val minutes = 1L shl (failures - 1).coerceAtMost(5)
        return minOf(minutes, 30L) * 60_000
    }
}
