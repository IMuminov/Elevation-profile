package app.elevationprofile.triplogger.service

/** What the service is doing, for the status screen. Written by the service thread, read by the UI. */
object LoggerStatus {
    @Volatile var running = false
    @Volatile var recording = false
    @Volatile var powered = false
    @Volatile var problem: String? = null
    @Volatile var lastFixMs = 0L
    @Volatile var lastSpeedMps: Double? = null
    @Volatile var lastAccM: Double? = null
    @Volatile var lastAltM: Double? = null
    @Volatile var pressureHpa: Double? = null
    @Volatile var accelHz = 0.0
    @Volatile var calibrationPairs = 0
    @Volatile var calibrationConsistency = 0.0
    @Volatile var calibrated = false
    @Volatile var lastLongitudinal: Double? = null
    @Volatile var lastUploadMs = 0L
    @Volatile var lastUploadResult: String = "never"
    @Volatile var uploadFailures = 0
    @Volatile var freeBytes = -1L
    @Volatile var oldestPendingMs: Long? = null
    @Volatile var warnings: List<String> = emptyList()
    @Volatile var lastAutoExport: String = "not yet"
    @Volatile var vibrationActive = false
    @Volatile var lastVibrationStd: Double? = null
    @Volatile var lastVibrationPeakHz: Double? = null
    @Volatile var lastEngineLabel: String? = null
    @Volatile var cruiseDropped = 0L
    /** The last live weather reading, or why the last fetch failed (for the status screen). */
    @Volatile var lastWeather: app.elevationprofile.triplogger.core.WeatherReading? = null
    @Volatile var lastWeatherProblem: String? = null
}
