package app.elevationprofile.triplogger.ui

import android.Manifest
import android.app.Activity
import android.app.DatePickerDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings as SystemSettings
import android.text.InputType
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import app.elevationprofile.triplogger.BuildConfig
import app.elevationprofile.triplogger.core.Housekeeping
import app.elevationprofile.triplogger.core.Mode
import app.elevationprofile.triplogger.data.LoggerDb
import app.elevationprofile.triplogger.data.Settings
import app.elevationprofile.triplogger.service.Exporter
import app.elevationprofile.triplogger.service.LoggerService
import app.elevationprofile.triplogger.service.LoggerStatus
import java.time.LocalDate
import java.time.ZoneId
import java.util.concurrent.Executors
import kotlin.math.roundToInt

/** One screen: status, setup checklist, actions and settings. Built in code; no layout files. */
class MainActivity : Activity() {

    private lateinit var settings: Settings
    private val ui = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()

    private lateinit var headline: TextView
    private lateinit var details: TextView
    private lateinit var setupBox: LinearLayout
    private lateinit var urlInput: EditText
    private lateinit var tokenInput: EditText
    private lateinit var delayInput: EditText
    private lateinit var everyInput: EditText
    private lateinit var modeGroup: RadioGroup
    private lateinit var thinBox: CheckBox
    private lateinit var weatherBox: CheckBox
    private lateinit var fromButton: Button
    private lateinit var toButton: Button
    private var rangeFrom: LocalDate = LocalDate.now().minusDays(1)
    private var rangeTo: LocalDate = LocalDate.now()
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
        setContentView(build())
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

    // ---- layout ---------------------------------------------------------------------------------------------------

    private fun build(): View {
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(16), dp(16), dp(32))
        }
        headline = TextView(this).apply { textSize = 24f; setTypeface(typeface, Typeface.BOLD) }
        details = TextView(this).apply { textSize = 16f; setTypeface(Typeface.MONOSPACE); setPadding(0, dp(8), 0, dp(8)) }
        col.addView(headline)
        col.addView(details)

        col.addView(section("Engine label (tap when the engine starts or stops)"))
        val labels = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        labels.addView(bigButton("Engine on", 0xFF2E7D32.toInt()) { engineLabel(true) })
        labels.addView(bigButton("Engine off", 0xFFC62828.toInt()) { engineLabel(false) })
        col.addView(labels)

        col.addView(section("Actions"))
        col.addView(button("Start the logger") { startLogger() })
        col.addView(button("Record now (until next plug/unplug)") { LoggerService.send(this, LoggerService.ACTION_START_NOW) })
        col.addView(button("Stop recording now") { LoggerService.send(this, LoggerService.ACTION_STOP_NOW) })
        col.addView(button("Upload now") { LoggerService.send(this, LoggerService.ACTION_UPLOAD_NOW) })
        col.addView(button("Export today to Downloads") { export(LocalDate.now(), LocalDate.now()) })
        col.addView(button("Export yesterday to Downloads") { LocalDate.now().minusDays(1).let { export(it, it) } })

        col.addView(section("Export or share several days"))
        fromButton = button("") { pickDate(rangeFrom) { rangeFrom = it; renderRange() } }
        toButton = button("") { pickDate(rangeTo) { rangeTo = it; renderRange() } }
        col.addView(fromButton)
        col.addView(toButton)
        renderRange()
        col.addView(button("Export these days to Downloads") { export(rangeFrom, rangeTo) })
        col.addView(button("Share these days (one zip)…") { share(rangeFrom, rangeTo) })

        col.addView(section("Setup"))
        setupBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        col.addView(setupBox)

        col.addView(section("Settings"))
        modeGroup = RadioGroup(this).apply {
            addView(RadioButton(context).apply { id = View.generateViewId(); text = "Record while charging (truck power)"; tag = Mode.POWER; minHeight = dp(48) })
            addView(RadioButton(context).apply { id = View.generateViewId(); text = "Record all the time"; tag = Mode.ALWAYS; minHeight = dp(48) })
        }
        for (i in 0 until modeGroup.childCount) {
            val rb = modeGroup.getChildAt(i) as RadioButton
            if (rb.tag == settings.mode) modeGroup.check(rb.id)
        }
        col.addView(modeGroup)
        thinBox = CheckBox(this).apply {
            text = "Thin steady highway driving (one record per 5 s while speed holds within 1 mph; saves 3–4× space)"
            isChecked = settings.cruiseThinning
            minHeight = dp(48)
        }
        col.addView(thinBox)
        weatherBox = CheckBox(this).apply {
            text = "Log the weather every 15 minutes (wind, temperature, rain, snow; from Open-Meteo, free, sends only a ~10 km area)"
            isChecked = settings.logWeather
            minHeight = dp(48)
        }
        col.addView(weatherBox)
        delayInput = field(col, "Keep recording after unplugging (minutes)", settings.stopDelayMin.toString(), InputType.TYPE_CLASS_NUMBER)
        everyInput = field(col, "Upload every (minutes)", settings.uploadEveryMin.toString(), InputType.TYPE_CLASS_NUMBER)
        urlInput = field(col, "Upload address (https://…), empty = keep on phone", settings.uploadUrl, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI)
        tokenInput = field(col, "Upload token", settings.uploadToken, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        col.addView(button("Save settings") { save() })
        col.addView(TextView(this).apply {
            text = "Version ${BuildConfig.VERSION_NAME} · device ${settings.deviceId.take(8)}"
            setPadding(0, dp(16), 0, 0)
        })
        return ScrollView(this).apply { addView(col) }
    }

    private fun section(title: String) = TextView(this).apply {
        text = title
        textSize = 18f
        setTypeface(typeface, Typeface.BOLD)
        setPadding(0, dp(20), 0, dp(4))
    }

    private fun button(label: String, onClick: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        minHeight = dp(48)
        layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)
        setOnClickListener { onClick() }
    }

    private fun bigButton(label: String, color: Int, onClick: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        textSize = 22f
        setTypeface(typeface, Typeface.BOLD)
        setTextColor(0xFFFFFFFF.toInt())
        setBackgroundColor(color)
        minHeight = dp(96)
        layoutParams = LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f).apply { setMargins(dp(4), dp(4), dp(4), dp(4)) }
        setOnClickListener { onClick() }
    }

    private fun field(parent: LinearLayout, label: String, value: String, type: Int): EditText {
        val input = EditText(this).apply {
            setText(value)
            inputType = type
            minHeight = dp(48)
            contentDescription = label
        }
        parent.addView(TextView(this).apply { text = label; labelFor = View.generateViewId().also { input.id = it } })
        parent.addView(input)
        return input
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).roundToInt()

    // ---- setup checklist ------------------------------------------------------------------------------------------

    private fun renderSetup() {
        setupBox.removeAllViews()
        fun item(done: Boolean, label: String, action: () -> Unit) {
            setupBox.addView(button((if (done) "✓ " else "✗ ") + label) { action() }.apply { isEnabled = !done })
        }
        item(hasFineLocation(), "Allow precise location") {
            requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 1)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            item(granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION), "Allow location all the time") {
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
            item(granted(Manifest.permission.POST_NOTIFICATIONS), "Allow the status notification") {
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 3)
            }
        }
        val pm = getSystemService(PowerManager::class.java)
        item(pm.isIgnoringBatteryOptimizations(packageName), "Turn off battery optimization for this app") {
            @Suppress("BatteryLife")
            startActivity(Intent(SystemSettings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
        }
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

    private fun save() {
        val delay = delayInput.text.toString().toIntOrNull()
        val every = everyInput.text.toString().toIntOrNull()
        val url = urlInput.text.toString().trim()
        if (delay == null || every == null) {
            toast("Minutes must be whole numbers")
            return
        }
        if (url.isNotEmpty() && !url.startsWith("https://")) {
            toast("The upload address must start with https://")
            return
        }
        val checked = findViewById<RadioButton>(modeGroup.checkedRadioButtonId)
        settings.mode = (checked?.tag as? Mode) ?: Mode.POWER
        settings.stopDelayMin = delay
        settings.uploadEveryMin = every
        settings.uploadUrl = url
        settings.uploadToken = tokenInput.text.toString()
        settings.cruiseThinning = thinBox.isChecked
        settings.logWeather = weatherBox.isChecked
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

    private fun renderRange() {
        fromButton.text = "From: $rangeFrom"
        toButton.text = "To: $rangeTo"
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

    // ---- status -----------------------------------------------------------------------------------------------------

    private fun render() {
        val s = LoggerStatus
        headline.text = when {
            !s.running -> "Logger is off"
            s.recording -> "● Recording"
            s.problem != null -> "Problem"
            settings.mode == Mode.POWER && !s.powered -> "Waiting for truck power"
            else -> "Waiting"
        }
        val now = System.currentTimeMillis()
        val fixAge = if (s.lastFixMs > 0) "${(now - s.lastFixMs) / 1000} s ago" else "none yet"
        val mph = s.lastSpeedMps?.let { "%.1f mph".format(it / MPS_PER_MPH) } ?: "–"
        val lon = s.lastLongitudinal?.let { "%+.2f m/s²".format(it) } ?: "–"
        details.text = buildString {
            s.problem?.let { append("! ").append(it).append("\n\n") }
            for (w in s.warnings) append("! ").append(w).append("\n\n")
            append("Power        ").append(if (s.powered) "plugged in" else "battery").append('\n')
            append("Last fix     ").append(fixAge).append('\n')
            append("Speed        ").append(mph).append('\n')
            append("Accuracy     ").append(s.lastAccM?.let { "%.0f m".format(it) } ?: "–").append('\n')
            append("Altitude     ").append(s.lastAltM?.let { "%.0f ft".format(it / M_PER_FT) } ?: "–").append('\n')
            append("Barometer    ").append(s.pressureHpa?.let { "%.1f hPa".format(it) } ?: "–").append('\n')
            append("Accel rate   ").append("%.0f Hz".format(s.accelHz)).append('\n')
            append("Fwd accel    ").append(lon).append('\n')
            append("Mount calib. ").append(
                if (s.calibrated) "done" else "learning (${s.calibrationPairs} samples, ${(s.calibrationConsistency * 100).roundToInt()}%)",
            ).append('\n')
            append("Points today ").append(storedToday).append('\n')
            append("Not uploaded ").append(pending).append(" rows\n")
            append("Last upload  ").append(s.lastUploadResult).append('\n')
            append("Free space   ").append(if (s.freeBytes >= 0) "%.1f GB".format(s.freeBytes / 1e9) else "–").append('\n')
            append("Idle sensor  ").append(
                if (s.vibrationActive) "sampling (stationary)" else "off (moving or not recording)",
            ).append('\n')
            append("Last vibr.   ").append(
                s.lastVibrationStd?.let { std ->
                    "%.3f m/s²".format(std) + (s.lastVibrationPeakHz?.let { " · peak %.1f Hz".format(it) } ?: "")
                } ?: "–",
            ).append('\n')
            append("Weather      ").append(weatherLine(now)).append('\n')
            append("Engine label ").append(s.lastEngineLabel ?: "none yet").append('\n')
            if (settings.cruiseThinning) append("Cruise thin  ").append(s.cruiseDropped).append(" rows skipped\n")
            append("Auto-export  ").append(if (settings.uploadUrl.isEmpty()) s.lastAutoExport else "off (uploading)")
        }
    }

    private fun weatherLine(now: Long): String {
        if (!settings.logWeather) return "off"
        val w = LoggerStatus.lastWeather
        val got = w?.let { r ->
            val f = r.tempC?.let { "%.0f°F".format(it * 9 / 5 + 32) } ?: "–"
            val wind = r.windMps?.let { "%.0f mph".format(it / MPS_PER_MPH) } ?: "–"
            val from = r.windDirDeg?.let { " from " + COMPASS[((it / 45.0).roundToInt() % 8 + 8) % 8] } ?: ""
            val wet = if ((r.precipMm ?: 0.0) > 0.0) " · rain/snow" else ""
            "$f, wind $wind$from$wet (${(now - r.tsMs) / 60_000} min ago)"
        } ?: "none yet"
        return LoggerStatus.lastWeatherProblem?.let { "$got · last try failed: $it" } ?: got
    }

    companion object {
        private val COMPASS = listOf("N", "NE", "E", "SE", "S", "SW", "W", "NW")
        private const val MPS_PER_MPH = 0.44704
        private const val M_PER_FT = 0.3048
    }
}
