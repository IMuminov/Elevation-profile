package app.elevationprofile.triplogger.service

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import app.elevationprofile.triplogger.R
import app.elevationprofile.triplogger.core.Fix
import app.elevationprofile.triplogger.core.GpsAccel
import app.elevationprofile.triplogger.core.LogEvent
import app.elevationprofile.triplogger.core.MotionAggregator
import app.elevationprofile.triplogger.core.MotionSecond
import app.elevationprofile.triplogger.core.MountCalibrator
import app.elevationprofile.triplogger.core.Override
import app.elevationprofile.triplogger.core.PolicyState
import app.elevationprofile.triplogger.core.RecordingPolicy
import app.elevationprofile.triplogger.core.Thinning
import app.elevationprofile.triplogger.core.Backoff
import app.elevationprofile.triplogger.core.CruiseThinning
import app.elevationprofile.triplogger.core.Vec3
import app.elevationprofile.triplogger.core.VibrationSummary
import app.elevationprofile.triplogger.core.WeatherPolicy
import app.elevationprofile.triplogger.core.WeatherReading
import app.elevationprofile.triplogger.data.LoggerDb
import app.elevationprofile.triplogger.data.Settings
import app.elevationprofile.triplogger.ui.MainActivity
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The always-on service. It stays in the foreground (so Android does not stop it), watches charging power, and records
 * GPS once a second, the accelerometer at about 50 Hz (stored as 1-second summaries) and the barometer while the
 * recording policy says so, plus one live weather reading every 15 minutes. Data is written to the phone's database every few seconds and uploaded in the background.
 * All recording state lives on one handler thread.
 */
class LoggerService : Service(), LocationListener, SensorEventListener {

    private lateinit var thread: HandlerThread
    private lateinit var handler: Handler
    private lateinit var settings: Settings
    private lateinit var db: LoggerDb
    private lateinit var uploader: Uploader
    private val uploadExecutor = Executors.newSingleThreadExecutor()
    private val uploading = AtomicBoolean(false)
    private val housekeepingExecutor = Executors.newSingleThreadExecutor()
    private val weatherExecutor = Executors.newSingleThreadExecutor()
    private val fetchingWeather = AtomicBoolean(false)
    private var lastWeatherOkMs: Long? = null
    private var lastWeatherTryMs: Long? = null
    private var lastFixLng = 0.0
    private var lastFixLat = 0.0
    private var lastFixWallMs = 0L
    private lateinit var housekeeper: Housekeeper
    private lateinit var vibration: VibrationRecorder

    private var policy = PolicyState(powered = false, lastUnplugMs = null)
    private var recording = false
    private var wakeLock: PowerManager.WakeLock? = null

    private val calibrator = MountCalibrator()
    private val aggregator = MotionAggregator(calibrator)
    private val gpsAccel = GpsAccel()
    private val thinning = Thinning()
    private var cruise: CruiseThinning? = null
    private var pressureHpa: Double? = null

    private val fixBuf = ArrayList<Fix>()
    private val motionBuf = ArrayList<MotionSecond>()
    private val eventBuf = ArrayList<LogEvent>()
    private val vibrationBuf = ArrayList<VibrationSummary>()
    private val weatherBuf = ArrayList<WeatherReading>()
    private var lastAutoExportCheckDay: LocalDate? = null
    private var lastFlushMs = 0L
    private var lastUploadAttemptMs = 0L
    private var lastPruneMs = 0L
    private var accelCount = 0
    private var accelWindowStartMs = 0L

    private val powerReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val powered = intent.action == Intent.ACTION_POWER_CONNECTED
            handler.post { onPower(powered) }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        settings = Settings(this)
        db = LoggerDb.get(this)
        uploader = Uploader(db, settings)
        housekeeper = Housekeeper(this, db, settings)
        createChannel()
        if (!enterForeground()) {
            stopSelf()
            return
        }
        thread = HandlerThread("logger").also { it.start() }
        handler = Handler(thread.looper)
        vibration = VibrationRecorder(getSystemService(SensorManager::class.java), handler, { v ->
            vibrationBuf.add(v)
            LoggerStatus.lastVibrationStd = v.magStd
            LoggerStatus.lastVibrationPeakHz = v.peakHz
        })
        LoggerStatus.running = true
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_POWER_CONNECTED)
            addAction(Intent.ACTION_POWER_DISCONNECTED)
        }
        registerReceiver(powerReceiver, filter)
        weatherExecutor.execute {
            // the 15-minute clock carries over a restart, so a reboot does not cost an extra call
            val last = runCatching { db.lastWeather() }.getOrNull()
            if (last != null) handler.post {
                lastWeatherOkMs = maxOf(lastWeatherOkMs ?: 0L, last.tsMs)
                if (LoggerStatus.lastWeather == null) LoggerStatus.lastWeather = last
            }
        }
        handler.post {
            val powered = isPluggedIn()
            policy = PolicyState(powered = powered, lastUnplugMs = null)
            LoggerStatus.powered = powered
            event("service_start", "powered=$powered mode=${settings.mode}")
            tick()
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!::handler.isInitialized) return START_NOT_STICKY
        when (intent?.action) {
            ACTION_START_NOW -> handler.post { setOverride(Override.ON) }
            ACTION_STOP_NOW -> handler.post { setOverride(Override.OFF) }
            ACTION_UPLOAD_NOW -> handler.post { flush(); startUpload(force = true) }
            ACTION_SETTINGS_CHANGED -> handler.post { applyThinningSetting(); evaluate(); updateNotification() }
            ACTION_ENGINE_ON -> handler.post { engineLabel(true) }
            ACTION_ENGINE_OFF -> handler.post { engineLabel(false) }
            ACTION_SHUTDOWN -> {
                handler.post { setRecording(false); flush() }
                handler.post { stopSelf() }
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        if (::handler.isInitialized) {
            runCatching { unregisterReceiver(powerReceiver) }
            handler.post {
                setRecording(false)
                event("service_stop", "")
                flush()
                thread.quitSafely()
            }
        }
        uploadExecutor.shutdown()
        housekeepingExecutor.shutdown()
        weatherExecutor.shutdown()
        LoggerStatus.running = false
        LoggerStatus.recording = false
        super.onDestroy()
    }

    // ---- policy -------------------------------------------------------------------------------------------------

    private fun onPower(powered: Boolean) {
        val now = System.currentTimeMillis()
        policy = RecordingPolicy.onPower(policy, powered, now)
        LoggerStatus.powered = powered
        event(if (powered) "power_on" else "power_off", "")
        evaluate()
    }

    private fun setOverride(o: Override) {
        policy = RecordingPolicy.onOverride(policy, o)
        event("manual", o.name)
        evaluate()
    }

    /** Ground truth for the idle detector (Part 1.7): only writes an event. */
    private fun engineLabel(on: Boolean) {
        event("engine_label", if (on) "on" else "off")
        LoggerStatus.lastEngineLabel = (if (on) "Engine on" else "Engine off") + " at " +
            LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm"))
        flush()
        updateNotification()
    }

    private fun applyThinningSetting() {
        val want = settings.cruiseThinning
        if (want == (cruise != null)) return
        cruise?.let { drainCruise(it) }
        cruise = if (want) CruiseThinning() else null
    }

    private fun drainCruise(c: CruiseThinning) {
        c.drain()
        fixBuf.addAll(c.takeFixes())
        motionBuf.addAll(c.takeMotion())
        LoggerStatus.cruiseDropped = c.droppedFixes + c.droppedMotion
    }

    private fun evaluate() {
        val now = System.currentTimeMillis()
        val want = RecordingPolicy.shouldRecord(policy, settings.mode, settings.stopDelayMin * 60_000L, now)
        setRecording(want)
    }

    private fun tick() {
        val now = System.currentTimeMillis()
        evaluate()
        if (recording) {
            wakeLock?.acquire(WAKE_LOCK_MS)
            vibration.tick(now)
            maybeFetchWeather(now)
        }
        LoggerStatus.vibrationActive = vibration.isActive
        if (now - lastFlushMs >= FLUSH_EVERY_MS) flush()
        val due = settings.uploadEveryMin * 60_000L + Backoff.delayMs(LoggerStatus.uploadFailures)
        if (now - lastUploadAttemptMs >= due) startUpload(force = false)
        if (now - lastPruneMs >= 3_600_000L) {
            lastPruneMs = now
            runCatching { housekeepingExecutor.execute { housekeeper.pruneAndCheck(now) } }
            updateNotification()
        }
        val today = LocalDate.now()
        if (today != lastAutoExportCheckDay) {
            lastAutoExportCheckDay = today
            flush()
            runCatching { housekeepingExecutor.execute { runCatching { housekeeper.autoExport(today) } } }
        }
        updateStatus()
        handler.postDelayed({ tick() }, TICK_MS)
    }

    // ---- recording ----------------------------------------------------------------------------------------------

    private fun setRecording(on: Boolean) {
        if (on == recording) return
        if (on) {
            if (!hasLocationPermission()) {
                LoggerStatus.problem = "Location permission is missing: open the app and allow it"
                return
            }
            val lm = getSystemService(LOCATION_SERVICE) as LocationManager
            try {
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, this, thread.looper)
            } catch (e: SecurityException) {
                LoggerStatus.problem = "Location permission was refused"
                return
            } catch (e: IllegalArgumentException) {
                LoggerStatus.problem = "This phone has no GPS"
                return
            }
            val sm = getSystemService(SENSOR_SERVICE) as SensorManager
            sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)?.let { sm.registerListener(this, it, ACCEL_PERIOD_US, handler) }
            sm.getDefaultSensor(Sensor.TYPE_PRESSURE)?.let { sm.registerListener(this, it, 1_000_000, handler) }
            val pm = getSystemService(POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "TripLogger:recording").apply {
                setReferenceCounted(false)
                acquire(WAKE_LOCK_MS) // renewed on every tick while recording
            }
            LoggerStatus.problem = null
            recording = true
            applyThinningSetting()
            vibration.reset(System.currentTimeMillis())
            event("record_start", "")
        } else {
            (getSystemService(LOCATION_SERVICE) as LocationManager).removeUpdates(this)
            (getSystemService(SENSOR_SERVICE) as SensorManager).unregisterListener(this)
            vibration.stop()
            aggregator.flush()?.let { addMotion(it) }
            cruise?.let { drainCruise(it) }
            wakeLock?.let { if (it.isHeld) it.release() }
            wakeLock = null
            recording = false
            event("record_stop", "")
            flush()
        }
        LoggerStatus.recording = recording
        updateNotification()
    }

    override fun onLocationChanged(location: Location) {
        val fix = Fix(
            tsMs = location.time,
            elapsedNanos = location.elapsedRealtimeNanos,
            lng = location.longitude,
            lat = location.latitude,
            altM = if (location.hasAltitude()) location.altitude else null,
            speedMps = if (location.hasSpeed()) location.speed.toDouble() else null,
            bearingDeg = if (location.hasBearing()) location.bearing.toDouble() else null,
            hAccM = if (location.hasAccuracy()) location.accuracy.toDouble() else null,
            vAccM = if (location.hasVerticalAccuracy()) location.verticalAccuracyMeters.toDouble() else null,
            speedAccMps = if (location.hasSpeedAccuracy()) location.speedAccuracyMetersPerSecond.toDouble() else null,
            pressureHpa = pressureHpa,
        )
        LoggerStatus.lastFixMs = System.currentTimeMillis()
        lastFixLng = fix.lng
        lastFixLat = fix.lat
        lastFixWallMs = LoggerStatus.lastFixMs
        LoggerStatus.lastSpeedMps = fix.speedMps
        LoggerStatus.lastAccM = fix.hAccM
        LoggerStatus.lastAltM = fix.altM
        gpsAccel.onFix(fix)?.let { s ->
            aggregator.horizontalAt(s.second)?.let { h -> calibrator.add(h.horizontal, h.up, s.accelMps2) }
            aggregator.setReference(s.accelMps2, s.lateralMps2 ?: 0.0, SystemClock.elapsedRealtimeNanos())
        }
        vibration.onFix(fix.tsMs, fix.speedMps)
        if (thinning.keepFix(fix)) {
            val c = cruise
            if (c == null) {
                fixBuf.add(fix)
            } else {
                c.addFix(fix)
                fixBuf.addAll(c.takeFixes())
                motionBuf.addAll(c.takeMotion())
            }
        }
    }

    @Deprecated("Needed for API < 29")
    override fun onStatusChanged(provider: String?, status: Int, extras: android.os.Bundle?) = Unit
    override fun onProviderEnabled(provider: String) = event("gps_enabled", provider)
    override fun onProviderDisabled(provider: String) = event("gps_disabled", provider)

    override fun onSensorChanged(e: SensorEvent) {
        when (e.sensor.type) {
            Sensor.TYPE_ACCELEROMETER -> {
                val wallMs = System.currentTimeMillis() - (SystemClock.elapsedRealtimeNanos() - e.timestamp) / 1_000_000
                accelCount++
                val raw = Vec3(e.values[0].toDouble(), e.values[1].toDouble(), e.values[2].toDouble())
                aggregator.onSample(e.timestamp, wallMs, raw)?.let { addMotion(it) }
            }
            Sensor.TYPE_PRESSURE -> {
                val p = e.values[0].toDouble()
                val prev = pressureHpa
                pressureHpa = if (prev == null) p else prev + (p - prev) * 0.3
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private fun addMotion(m: MotionSecond) {
        LoggerStatus.lastLongitudinal = m.longitudinal
        if (!thinning.keepMotion(m.tsMs)) return
        val c = cruise
        if (c == null) {
            motionBuf.add(m)
        } else {
            c.addMotion(m)
            fixBuf.addAll(c.takeFixes())
            motionBuf.addAll(c.takeMotion())
            LoggerStatus.cruiseDropped = c.droppedFixes + c.droppedMotion
        }
    }

    /** Live weather (upload v3): one reading per 15 minutes while recording, at the cell of the latest fix. */
    private fun maybeFetchWeather(now: Long) {
        if (!settings.logWeather || lastFixWallMs == 0L || now - lastFixWallMs > WeatherPolicy.FIX_MAX_AGE_MS) return
        if (!WeatherPolicy.due(now, lastWeatherOkMs, lastWeatherTryMs)) return
        if (!fetchingWeather.compareAndSet(false, true)) return
        lastWeatherTryMs = now
        val lng = lastFixLng
        val lat = lastFixLat
        val started = runCatching {
            weatherExecutor.execute {
                try {
                    val r = WeatherFetcher.fetch(lng, lat, System.currentTimeMillis())
                    handler.post {
                        r.onSuccess { w ->
                            weatherBuf.add(w)
                            lastWeatherOkMs = w.tsMs
                            LoggerStatus.lastWeather = w
                            LoggerStatus.lastWeatherProblem = null
                        }.onFailure { e ->
                            LoggerStatus.lastWeatherProblem = e.javaClass.simpleName + (e.message?.let { ": $it" } ?: "")
                        }
                    }
                } finally {
                    fetchingWeather.set(false)
                }
            }
        }
        if (started.isFailure) fetchingWeather.set(false) // the executor is shut down: the service is stopping
    }

    private fun event(type: String, detail: String) {
        eventBuf.add(LogEvent(System.currentTimeMillis(), type, detail))
    }

    private fun flush() {
        lastFlushMs = System.currentTimeMillis()
        if (fixBuf.isEmpty() && motionBuf.isEmpty() && eventBuf.isEmpty() && vibrationBuf.isEmpty() && weatherBuf.isEmpty()) return
        try {
            db.insertAll(fixBuf, motionBuf, eventBuf, vibrationBuf, weatherBuf)
            fixBuf.clear()
            motionBuf.clear()
            eventBuf.clear()
            vibrationBuf.clear()
            weatherBuf.clear()
        } catch (e: android.database.SQLException) {
            LoggerStatus.problem = "Could not save data: ${e.message}"
            // Keep the buffers and retry on the next flush, but never let them grow without bound.
            if (fixBuf.size > 50_000) fixBuf.subList(0, fixBuf.size - 50_000).clear()
            if (motionBuf.size > 50_000) motionBuf.subList(0, motionBuf.size - 50_000).clear()
        }
    }

    private fun startUpload(force: Boolean) {
        lastUploadAttemptMs = System.currentTimeMillis()
        if (!uploading.compareAndSet(false, true)) return
        if (force) LoggerStatus.uploadFailures = 0
        uploadExecutor.execute {
            try {
                uploader.uploadAll()
            } catch (e: RuntimeException) {
                LoggerStatus.lastUploadResult = "failed: ${e.javaClass.simpleName}"
            } finally {
                uploading.set(false)
            }
        }
    }

    private fun updateStatus() {
        val now = System.currentTimeMillis()
        if (accelWindowStartMs > 0) LoggerStatus.accelHz = accelCount * 1000.0 / (now - accelWindowStartMs).coerceAtLeast(1)
        accelCount = 0
        accelWindowStartMs = now
        LoggerStatus.pressureHpa = pressureHpa
        LoggerStatus.calibrationPairs = calibrator.pairCount
        LoggerStatus.calibrationConsistency = calibrator.consistency
        LoggerStatus.calibrated = LoggerStatus.lastLongitudinal != null
    }

    // ---- platform helpers ---------------------------------------------------------------------------------------

    private fun hasLocationPermission() =
        checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

    private fun isPluggedIn(): Boolean {
        val bm = getSystemService(BATTERY_SERVICE) as BatteryManager
        if (bm.isCharging) return true
        val sticky = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        return (sticky?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0
    }

    private fun createChannel() {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, getString(R.string.channel_name), NotificationManager.IMPORTANCE_LOW),
        )
    }

    private fun notification(): Notification {
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val text = when {
            LoggerStatus.warnings.isNotEmpty() -> LoggerStatus.warnings.first()
            recording -> getString(R.string.notif_recording) + (LoggerStatus.lastEngineLabel?.let { " · label: $it" } ?: "")
            LoggerStatus.problem != null -> LoggerStatus.problem
            else -> getString(R.string.notif_waiting)
        }
        fun action(label: String, act: String, code: Int): Notification.Action {
            val pi = PendingIntent.getForegroundService(
                this, code, Intent(this, LoggerService::class.java).setAction(act),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            return Notification.Action.Builder(null, label, pi).build()
        }
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(text)
            .setOngoing(true)
            .setContentIntent(open)
            .addAction(action(getString(R.string.engine_on), ACTION_ENGINE_ON, 1))
            .addAction(action(getString(R.string.engine_off), ACTION_ENGINE_OFF, 2))
            .build()
    }

    private fun updateNotification() {
        getSystemService(NotificationManager::class.java).notify(NOTIF_ID, notification())
    }

    private fun enterForeground(): Boolean = try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        } else {
            startForeground(NOTIF_ID, notification())
        }
        true
    } catch (e: RuntimeException) {
        // SecurityException without location permission; ForegroundServiceStartNotAllowedException from the background.
        LoggerStatus.problem = "Could not start: ${e.javaClass.simpleName}. Open the app and allow location."
        false
    }

    companion object {
        const val ACTION_START_NOW = "app.elevationprofile.triplogger.START_NOW"
        const val ACTION_STOP_NOW = "app.elevationprofile.triplogger.STOP_NOW"
        const val ACTION_UPLOAD_NOW = "app.elevationprofile.triplogger.UPLOAD_NOW"
        const val ACTION_SETTINGS_CHANGED = "app.elevationprofile.triplogger.SETTINGS_CHANGED"
        const val ACTION_SHUTDOWN = "app.elevationprofile.triplogger.SHUTDOWN"
        const val ACTION_ENGINE_ON = "app.elevationprofile.triplogger.ENGINE_ON"
        const val ACTION_ENGINE_OFF = "app.elevationprofile.triplogger.ENGINE_OFF"
        private const val CHANNEL = "logger"
        private const val NOTIF_ID = 1
        private const val TICK_MS = 10_000L
        private const val FLUSH_EVERY_MS = 10_000L
        private const val ACCEL_PERIOD_US = 20_000 // 50 Hz
        private const val WAKE_LOCK_MS = 5 * 60_000L

        fun send(context: Context, action: String? = null) {
            val i = Intent(context, LoggerService::class.java)
            if (action != null) i.action = action
            context.startForegroundService(i)
        }
    }
}
