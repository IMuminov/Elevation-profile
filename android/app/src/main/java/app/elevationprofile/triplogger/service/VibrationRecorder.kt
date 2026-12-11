package app.elevationprofile.triplogger.service

import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import app.elevationprofile.triplogger.core.StationaryClock
import app.elevationprofile.triplogger.core.VibrationSummary
import app.elevationprofile.triplogger.core.VibrationWindow

/**
 * Engine idle detector (Part 1.6). While the truck is stationary, samples the accelerometer as fast as the phone
 * allows without the HIGH_SAMPLING_RATE_SENSORS permission (200 Hz; many phones deliver less) and emits a
 * [VibrationSummary] every [windowMs]. Runs on the service's handler thread; the 50 Hz motion recording is separate.
 */
class VibrationRecorder(
    private val sensors: SensorManager,
    private val handler: Handler,
    private val onSummary: (VibrationSummary) -> Unit,
    private val windowMs: Long = 30_000,
) : SensorEventListener {
    private var clock = StationaryClock(startMs = System.currentTimeMillis())
    private val window = VibrationWindow()
    private var active = false
    private var windowStartMs = 0L

    val isActive get() = active

    fun onFix(tsMs: Long, speedMps: Double?) {
        clock.onFix(tsMs, speedMps)
        if (active && !clock.stationary(System.currentTimeMillis())) stop()
    }

    /** Called every service tick while recording. */
    fun tick(nowMs: Long) {
        if (!active && clock.stationary(nowMs)) start(nowMs)
        if (active && nowMs - windowStartMs >= windowMs) {
            window.finish(windowStartMs)?.let(onSummary)
            windowStartMs = nowMs
        }
    }

    private fun start(nowMs: Long) {
        val accel = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) ?: return
        window.clear()
        windowStartMs = nowMs
        // 5,000 µs = 200 Hz, the most an app may ask for without HIGH_SAMPLING_RATE_SENSORS (Android 12+).
        active = runCatching { sensors.registerListener(this, accel, PERIOD_US, handler) }.getOrDefault(false)
    }

    /** Stops sampling (truck moving, or recording stopped). A partial window is kept if it has enough samples. */
    fun stop() {
        if (!active) return
        sensors.unregisterListener(this)
        active = false
        window.finish(windowStartMs)?.let(onSummary)
    }

    /** Recording restarted: wait for a fresh minute without movement. */
    fun reset(nowMs: Long) {
        stop()
        clock = StationaryClock(startMs = nowMs)
    }

    override fun onSensorChanged(e: SensorEvent) {
        if (active) window.add(e.timestamp, e.values[0].toDouble(), e.values[1].toDouble(), e.values[2].toDouble())
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private companion object {
        const val PERIOD_US = 5_000
    }
}
