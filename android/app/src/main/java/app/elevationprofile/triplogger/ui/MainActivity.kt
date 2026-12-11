package app.elevationprofile.triplogger.ui

import android.Manifest
import android.app.Activity
import android.app.DatePickerDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings as SystemSettings
import android.widget.Toast
import app.elevationprofile.triplogger.BuildConfig
import app.elevationprofile.triplogger.core.Housekeeping
import app.elevationprofile.triplogger.data.LoggerDb
import app.elevationprofile.triplogger.data.Settings
import app.elevationprofile.triplogger.service.Exporter
import app.elevationprofile.triplogger.service.LoggerService
import app.elevationprofile.triplogger.service.LoggerStatus
import java.time.LocalDate
import java.time.ZoneId
import java.util.concurrent.Executors

/** The one screen ([MainScreen]): status, engine labels, export, setup and settings. Built in code; no layout files. */
class MainActivity : Activity() {

    private lateinit var settings: Settings
    private val ui = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()

    private lateinit var screen: MainScreen
    @Volatile private var storedToday = 0L
    @Volatile private var pending = 0L

    private val refresher = object : Runnable {
        override fun run() {
            render()
            ui.postDelayed(this, 1000)
        }
    }
    private val counter = object : Runnable {
        override fun run() {
            io.execute {
                val db = LoggerDb.get(this@MainActivity)
                val start = LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
                storedToday = db.pointCountSince(start)
                pending = db.pendingCount()
            }
            ui.postDelayed(this, 5000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        settings = Settings(this)
        screen = MainScreen(this, settings, actions, BuildConfig.VERSION_NAME)
        styleWindow()
        setContentView(screen.root)
    }

    /** The header's blue runs under the status bar; content keeps clear of the bars (edge-to-edge on Android 15). */
    private fun styleWindow() {
        @Suppress("DEPRECATION")
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) window.statusBarColor = Palette.PRIMARY
        screen.root.setOnApplyWindowInsetsListener { v, insets ->
            val top: Int
            val bottom: Int
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val bars = insets.getInsets(android.view.WindowInsets.Type.systemBars() or android.view.WindowInsets.Type.ime())
                top = bars.top
                bottom = bars.bottom
            } else {
                @Suppress("DEPRECATION")
                top = insets.systemWindowInsetTop
                @Suppress("DEPRECATION")
                bottom = insets.systemWindowInsetBottom
            }
            screen.setTopInset(if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) top else 0)
            v.setPadding(0, 0, 0, if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) bottom else 0)
            insets
        }
    }

    override fun onResume() {
        super.onResume()
        renderSetup()
        if (settings.serviceEnabled && hasFineLocation()) LoggerService.send(this)
        ui.post(refresher)
        ui.post(counter)
    }

    override fun onPause() {
        ui.removeCallbacks(refresher)
        ui.removeCallbacks(counter)
        super.onPause()
    }

    override fun onDestroy() {
        io.shutdown()
        super.onDestroy()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        renderSetup()
    }

    private val actions = object : ScreenActions {
        override fun startLogger() = this@MainActivity.startLogger()
        override fun recordNow() = LoggerService.send(this@MainActivity, LoggerService.ACTION_START_NOW)
        override fun stopNow() = LoggerService.send(this@MainActivity, LoggerService.ACTION_STOP_NOW)
        override fun uploadNow() {
            LoggerService.send(this@MainActivity, LoggerService.ACTION_UPLOAD_NOW)
            toast("Uploading…")
        }
        override fun engineLabel(on: Boolean) = this@MainActivity.engineLabel(on)
        override fun export(from: LocalDate, to: LocalDate) = this@MainActivity.export(from, to)
        override fun share(from: LocalDate, to: LocalDate) = this@MainActivity.share(from, to)
        override fun pickDate(current: LocalDate, onPick: (LocalDate) -> Unit) = this@MainActivity.pickDate(current, onPick)
        override fun save(values: SettingsValues) = this@MainActivity.save(values)
    }

    // ---- setup checklist ------------------------------------------------------------------------------------------

    private fun renderSetup() {
        val items = ArrayList<SetupItem>()
        items += SetupItem(hasFineLocation(), "Allow precise location") {
            requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 1)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            items += SetupItem(granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION), "Allow location all the time") {
                if (!hasFineLocation()) {
                    toast("Allow precise location first")
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    toast("Choose \"Allow all the time\" on the next screen")
                    openAppSettings()
                } else {
                    requestPermissions(arrayOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION), 2)
                }
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            items += SetupItem(granted(Manifest.permission.POST_NOTIFICATIONS), "Allow the status notification") {
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 3)
            }
        }
        val pm = getSystemService(PowerManager::class.java)
        items += SetupItem(pm.isIgnoringBatteryOptimizations(packageName), "Turn off battery optimization") {
            @Suppress("BatteryLife")
            startActivity(Intent(SystemSettings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
        }
        screen.renderSetup(items)
    }

    private fun granted(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    private fun hasFineLocation() = granted(Manifest.permission.ACCESS_FINE_LOCATION)

    private fun openAppSettings() {
        startActivity(Intent(SystemSettings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
    }

    // ---- actions --------------------------------------------------------------------------------------------------

    private fun startLogger() {
        if (!hasFineLocation()) {
            toast("Allow precise location first")
            return
        }
        settings.serviceEnabled = true
        LoggerService.send(this)
        toast("Logger started")
    }

    private fun save(v: SettingsValues) {
        val delay = v.stopDelay.trim().toIntOrNull()
        val every = v.uploadEvery.trim().toIntOrNull()
        val url = v.url.trim()
        if (delay == null || every == null) {
            toast("Minutes must be whole numbers")
            return
        }
        if (url.isNotEmpty() && !url.startsWith("https://")) {
            toast("The upload address must start with https://")
            return
        }
        settings.mode = v.mode
        settings.stopDelayMin = delay
        settings.uploadEveryMin = every
        settings.uploadUrl = url
        settings.uploadToken = v.token
        settings.cruiseThinning = v.cruiseThinning
        settings.logWeather = v.logWeather
        if (LoggerStatus.running) LoggerService.send(this, LoggerService.ACTION_SETTINGS_CHANGED)
        toast("Saved")
    }

    private fun engineLabel(on: Boolean) {
        if (!LoggerStatus.running) {
            toast("Start the logger first")
            return
        }
        LoggerService.send(this, if (on) LoggerService.ACTION_ENGINE_ON else LoggerService.ACTION_ENGINE_OFF)
        toast(if (on) "Marked: engine on" else "Marked: engine off")
    }

    private fun pickDate(current: LocalDate, onPick: (LocalDate) -> Unit) {
        DatePickerDialog(this, { _, y, m, d -> onPick(LocalDate.of(y, m + 1, d)) }, current.year, current.monthValue - 1, current.dayOfMonth).show()
    }

    private fun export(from: LocalDate, to: LocalDate) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && !granted(Manifest.permission.WRITE_EXTERNAL_STORAGE)) {
            requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), 4)
            return
        }
        Housekeeping.checkRange(from, to)?.let { toast(it); return }
        toast("Exporting…")
        io.execute {
            val msg = try {
                Exporter.exportDays(this, from, to)
            } catch (e: Exception) {
                "Export failed: ${e.message ?: e.javaClass.simpleName}"
            }
            ui.post { toast(msg) }
        }
    }

    private fun share(from: LocalDate, to: LocalDate) {
        Housekeeping.checkRange(from, to)?.let { toast(it); return }
        toast("Preparing the zip…")
        io.execute {
            val (intent, msg) = try {
                Exporter.shareIntent(this, from, to)
            } catch (e: Exception) {
                null to "Share failed: ${e.message ?: e.javaClass.simpleName}"
            }
            ui.post {
                toast(msg)
                if (intent != null && !isFinishing) startActivity(intent)
            }
        }
    }

    private fun toast(msg: String) = Toast.makeText(this, msg, Toast.LENGTH_LONG).show()

    private fun render() = screen.render(LoggerStatus, Counts(storedToday, pending), System.currentTimeMillis())
}
