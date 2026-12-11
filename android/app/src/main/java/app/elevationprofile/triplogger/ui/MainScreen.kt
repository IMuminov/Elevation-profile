package app.elevationprofile.triplogger.ui

import android.annotation.SuppressLint
import android.content.Context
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
import app.elevationprofile.triplogger.core.Mode
import app.elevationprofile.triplogger.data.Settings
import app.elevationprofile.triplogger.service.LoggerStatus
import java.time.LocalDate
import kotlin.math.roundToInt

/** What the buttons on the screen do (MainActivity implements them). */
interface ScreenActions {
    fun startLogger()
    fun recordNow()
    fun stopNow()
    fun uploadNow()
    fun engineLabel(on: Boolean)
    fun export(from: LocalDate, to: LocalDate)
    fun share(from: LocalDate, to: LocalDate)
    fun pickDate(current: LocalDate, onPick: (LocalDate) -> Unit)
    fun save(values: SettingsValues)
}

/** The settings form as typed (checked in MainActivity.save). */
data class SettingsValues(
    val mode: Mode, val cruiseThinning: Boolean, val logWeather: Boolean,
    val stopDelay: String, val uploadEvery: String, val url: String, val token: String,
)

/** One line of the setup checklist. */
data class SetupItem(val done: Boolean, val label: String, val action: () -> Unit)

/** Counts read from the database in the background. */
data class Counts(val pointsToday: Long, val pending: Long)

/**
 * The app's one screen, built in code: a coloured header with the recording state, then cards (engine labels, now,
 * weather, data and upload, recording, export, setup, sensors, settings). [render] refreshes the figures each second.
 */
@SuppressLint("SetTextI18n") // English only, like the rest of the app
class MainScreen(private val ctx: Context, private val settings: Settings, private val actions: ScreenActions, version: String) {
    private val ui = Ui(ctx)
    private val dp = ui::dp

    private val header = ui.column()
    private val headline = ui.text("", 26f, Palette.ON_COLOR, bold = true)
    private val subline = ui.text("", 14.5f, 0xDDFFFFFF.toInt())
    private val statePill = ui.pill("", Palette.ON_COLOR, 0x33FFFFFF)
    private val alerts = ui.column()
    private val lastLabel = ui.text("", 13.5f, Palette.MUTED)
    private lateinit var speed: TextView
    private lateinit var lastFix: TextView
    private lateinit var accuracy: TextView
    private lateinit var altitude: TextView
    private lateinit var power: TextView
    private val wxMain = ui.text("", 22f, Palette.INK, bold = true)
    private val wxSub = ui.text("", 13.5f, Palette.MUTED)
    private lateinit var pointsToday: TextView
    private lateinit var waiting: TextView
    private lateinit var lastUpload: TextView
    private lateinit var freeSpace: TextView
    private lateinit var autoExport: TextView
    private lateinit var accelRate: TextView
    private lateinit var fwdAccel: TextView
    private lateinit var mount: TextView
    private lateinit var barometer: TextView
    private lateinit var idleSensor: TextView
    private lateinit var vibration: TextView
    private lateinit var cruise: TextView
    private lateinit var startButton: Button
    private lateinit var setupBody: LinearLayout
    private val setupPill = ui.pill("", Palette.OK, Palette.OK_TINT)
    private lateinit var fromButton: Button
    private lateinit var toButton: Button
    private var rangeFrom: LocalDate = LocalDate.now().minusDays(1)
    private var rangeTo: LocalDate = LocalDate.now()
    private lateinit var modeGroup: RadioGroup
    private lateinit var thinBox: CheckBox
    private lateinit var weatherBox: CheckBox
    private lateinit var delayInput: EditText
    private lateinit var everyInput: EditText
    private lateinit var urlInput: EditText
    private lateinit var tokenInput: EditText

    val root: View

    init {
        val page = ui.column().apply { setBackgroundColor(Palette.BG) }
        buildHeader()
        page.addView(header)
        val body = ui.column().apply { setPadding(dp(14), dp(4), dp(14), dp(28)) }
        page.addView(body)
        body.addView(alerts)
        buildEngine(body)
        buildNow(body)
        buildWeather(body)
        buildData(body)
        buildRecording(body)
        buildExport(body)
        buildSetup(body)
        buildSensors(body)
        buildSettings(body)
        body.addView(ui.text("Trip Logger $version · device ${settings.deviceId.take(8)}", 12.5f, Palette.MUTED).apply {
            setPadding(dp(4), dp(18), 0, 0)
        })
        root = ScrollView(ctx).apply {
            setBackgroundColor(Palette.BG)
            isFillViewport = true
            addView(page)
        }
    }

    /** Extra top padding for the status bar (the header's colour runs under it). */
    fun setTopInset(px: Int) = header.setPadding(dp(18), px + dp(14), dp(18), dp(20))

    private fun buildHeader() {
        header.setBackgroundColor(Palette.PRIMARY)
        setTopInset(0)
        val top = ui.row()
        top.addView(ui.text("Trip Logger", 15f, 0xCCFFFFFF.toInt(), bold = true).apply {
            layoutParams = LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f)
        })
        top.addView(statePill)
        header.addView(top)
        header.addView(headline.apply { setPadding(0, dp(10), 0, 0) })
        header.addView(subline.apply { setPadding(0, dp(2), 0, 0) })
    }

    private fun buildEngine(body: LinearLayout) {
        val c = ui.card(body, "Engine", "Tap when you start or shut down the engine. It only writes a note.")
        val r = ui.row().apply { setPadding(0, dp(8), 0, 0) }
        r.addView(ui.bigButton("Engine on", Palette.OK) { actions.engineLabel(true) })
        r.addView(ui.bigButton("Engine off", Palette.BAD) { actions.engineLabel(false) })
        c.addView(r)
        c.addView(lastLabel.apply { setPadding(dp(4), dp(8), 0, 0) })
    }

    private fun buildNow(body: LinearLayout) {
        val c = ui.card(body, "Right now")
        speed = ui.keyValue(c, "Speed")
        lastFix = ui.keyValue(c, "Last GPS fix")
        accuracy = ui.keyValue(c, "GPS accuracy")
        altitude = ui.keyValue(c, "Altitude")
        power = ui.keyValue(c, "Power")
    }

    private fun buildWeather(body: LinearLayout) {
        val c = ui.card(body, "Weather")
        c.addView(wxMain.apply { setPadding(0, dp(6), 0, 0) })
        c.addView(wxSub.apply { setPadding(0, dp(2), 0, 0) })
    }

    private fun buildData(body: LinearLayout) {
        val c = ui.card(body, "Data and upload")
        pointsToday = ui.keyValue(c, "GPS points today")
        waiting = ui.keyValue(c, "Waiting to upload")
        lastUpload = ui.keyValue(c, "Last upload")
        freeSpace = ui.keyValue(c, "Free space")
        autoExport = ui.keyValue(c, "Auto-export")
        c.addView(ui.button("Upload now") { actions.uploadNow() })
    }

    private fun buildRecording(body: LinearLayout) {
        val c = ui.card(body, "Recording", "Record now and Stop last until the next plug-in or unplug.")
        startButton = ui.primaryButton("Start the logger") { actions.startLogger() }
        c.addView(startButton)
        c.addView(ui.pair(ui.button("Record now") { actions.recordNow() }, ui.button("Stop recording") { actions.stopNow() }))
    }

    private fun buildExport(body: LinearLayout) {
        val c = ui.card(body, "Export", "Files go to Downloads/TripLogger. Share puts the days in one zip.")
        c.addView(ui.pair(
            ui.button("Today") { LocalDate.now().let { actions.export(it, it) } },
            ui.button("Yesterday") { LocalDate.now().minusDays(1).let { actions.export(it, it) } },
        ))
        fromButton = ui.button("") { actions.pickDate(rangeFrom) { rangeFrom = it; renderRange() } }
        toButton = ui.button("") { actions.pickDate(rangeTo) { rangeTo = it; renderRange() } }
        c.addView(ui.text("Several days", 13.5f, Palette.MUTED).apply { setPadding(0, dp(12), 0, 0) })
        c.addView(ui.pair(fromButton, toButton))
        renderRange()
        c.addView(ui.pair(
            ui.button("Export days") { actions.export(rangeFrom, rangeTo) },
            ui.button("Share zip…") { actions.share(rangeFrom, rangeTo) },
        ))
    }

    private fun buildSetup(body: LinearLayout) {
        val c = ui.card(body, null)
        val top = ui.row()
        top.addView(ui.text("Setup", 17f, Palette.INK, bold = true).apply { layoutParams = LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f) })
        top.addView(setupPill)
        c.addView(top)
        setupBody = ui.column()
        c.addView(setupBody)
    }

    private fun buildSensors(body: LinearLayout) {
        val c = ui.card(body, "Sensors")
        accelRate = ui.keyValue(c, "Accelerometer")
        fwdAccel = ui.keyValue(c, "Forward accel.")
        mount = ui.keyValue(c, "Mount")
        barometer = ui.keyValue(c, "Barometer")
        idleSensor = ui.keyValue(c, "Idle sensor")
        vibration = ui.keyValue(c, "Last vibration")
        cruise = ui.keyValue(c, "Cruise thinning")
    }

    private fun buildSettings(body: LinearLayout) {
        val c = ui.card(body, "Settings")
        c.addView(ui.text("When to record", 13.5f, Palette.MUTED).apply { setPadding(0, dp(8), 0, 0) })
        modeGroup = RadioGroup(ctx).apply {
            addView(radio("Record while charging (truck power)", Mode.POWER))
            addView(radio("Record all the time", Mode.ALWAYS))
        }
        for (i in 0 until modeGroup.childCount) {
            val rb = modeGroup.getChildAt(i) as RadioButton
            if (rb.tag == settings.mode) modeGroup.check(rb.id)
        }
        c.addView(modeGroup)
        weatherBox = check("Log the weather every 15 minutes", "Wind, temperature, rain and snow from Open-Meteo (free). Sends only a ~10 km area.", settings.logWeather)
        c.addView(weatherBox)
        thinBox = check("Save only what changes", "A GPS point when speed or heading changes (at least every 15 s), motion every 5 s. About 5× smaller, same MPG.", settings.cruiseThinning)
        c.addView(thinBox)
        delayInput = ui.field(c, "Keep recording after unplugging (minutes)", settings.stopDelayMin.toString(), InputType.TYPE_CLASS_NUMBER)
        everyInput = ui.field(c, "Upload every (minutes)", settings.uploadEveryMin.toString(), InputType.TYPE_CLASS_NUMBER)
        urlInput = ui.field(c, "Upload address (https://…), empty = keep on the phone", settings.uploadUrl, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI)
        tokenInput = ui.field(c, "Upload token", settings.uploadToken, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        c.addView(ui.primaryButton("Save settings") {
            val checked = (0 until modeGroup.childCount).map { modeGroup.getChildAt(it) as RadioButton }.firstOrNull { it.isChecked }
            actions.save(SettingsValues(
                (checked?.tag as? Mode) ?: Mode.POWER, thinBox.isChecked, weatherBox.isChecked,
                delayInput.text.toString(), everyInput.text.toString(), urlInput.text.toString(), tokenInput.text.toString(),
            ))
        }.apply { (layoutParams as LinearLayout.LayoutParams).topMargin = dp(16) })
    }

    private fun radio(label: String, mode: Mode) = RadioButton(ctx).apply {
        id = View.generateViewId()
        text = label
        textSize = 15f
        setTextColor(Palette.INK)
        buttonTintList = android.content.res.ColorStateList.valueOf(Palette.PRIMARY)
        tag = mode
        minHeight = dp(48)
    }

    private fun check(title: String, hint: String, on: Boolean) = CheckBox(ctx).apply {
        text = android.text.SpannableStringBuilder(title).apply {
            append("\n")
            val start = length
            append(hint)
            setSpan(android.text.style.ForegroundColorSpan(Palette.MUTED), start, length, 0)
            setSpan(android.text.style.RelativeSizeSpan(0.88f), start, length, 0)
        }
        textSize = 15f
        setTextColor(Palette.INK)
        buttonTintList = android.content.res.ColorStateList.valueOf(Palette.PRIMARY)
        isChecked = on
        minHeight = dp(48)
        setPadding(dp(4), dp(10), 0, dp(10))
        layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)
    }

    private fun renderRange() {
        fromButton.text = "From ${rangeFrom.monthValue}/${rangeFrom.dayOfMonth}"
        toButton.text = "To ${rangeTo.monthValue}/${rangeTo.dayOfMonth}"
    }

    // ---- refresh ----------------------------------------------------------------------------------------------------

    fun renderSetup(items: List<SetupItem>) {
        setupBody.removeAllViews()
        val left = items.count { !it.done }
        setupPill.text = if (left == 0) "All set" else "$left to do"
        setupPill.setTextColor(if (left == 0) Palette.OK else Palette.WARN)
        setupPill.background = ui.rounded(if (left == 0) Palette.OK_TINT else Palette.WARN_TINT, 999)
        for (it in items) {
            if (it.done) {
                setupBody.addView(ui.text("✓  ${it.label}", 14.5f, Palette.OK).apply {
                    setPadding(dp(2), dp(10), 0, dp(4))
                })
            } else {
                setupBody.addView(ui.button("${it.label}  →") { it.action() })
            }
        }
    }

    fun render(s: LoggerStatus, counts: Counts, now: Long) {
        val (title, pill, pillBg) = when {
            !s.running -> Triple("Logger is off", "Off", 0x33FFFFFF)
            s.recording -> Triple("Recording", "● Live", Palette.OK)
            s.problem != null -> Triple("Needs attention", "Problem", Palette.BAD)
            settings.mode == Mode.POWER && !s.powered -> Triple("Waiting for truck power", "Waiting", 0x33FFFFFF)
            else -> Triple("Waiting", "Waiting", 0x33FFFFFF)
        }
        headline.text = title
        statePill.text = pill
        statePill.background = ui.rounded(pillBg, 999)
        subline.text = (if (settings.mode == Mode.ALWAYS) "Records all the time" else "Records on truck power") +
            (if (s.lastFixMs > 0) " · fix ${ago(now - s.lastFixMs)}" else "")
        startButton.visibility = if (s.running) View.GONE else View.VISIBLE

        renderAlerts(s)
        lastLabel.text = "Last label: " + (s.lastEngineLabel ?: "none yet")

        speed.text = s.lastSpeedMps?.let { "%.1f mph".format(it / MPS_PER_MPH) } ?: "–"
        lastFix.text = if (s.lastFixMs > 0) ago(now - s.lastFixMs) else "none yet"
        accuracy.text = s.lastAccM?.let { "±%.0f ft".format(it / M_PER_FT) } ?: "–"
        altitude.text = s.lastAltM?.let { "%,.0f ft".format(it / M_PER_FT) } ?: "–"
        power.text = if (s.powered) "Plugged in" else "On battery"

        renderWeather(s, now)

        pointsToday.text = "%,d".format(counts.pointsToday)
        waiting.text = "%,d rows".format(counts.pending)
        lastUpload.text = s.lastUploadResult
        lastUpload.setTextColor(if (s.lastUploadResult.startsWith("failed")) Palette.BAD else Palette.INK)
        freeSpace.text = if (s.freeBytes >= 0) "%.1f GB".format(s.freeBytes / 1e9) else "–"
        autoExport.text = if (settings.uploadUrl.isEmpty()) s.lastAutoExport else "Off (uploading)"

        accelRate.text = "%.0f Hz".format(s.accelHz)
        fwdAccel.text = s.lastLongitudinal?.let { "%+.2f m/s²".format(it) } ?: "–"
        mount.text = if (s.calibrated) "Calibrated" else "Learning (${s.calibrationPairs} samples, ${(s.calibrationConsistency * 100).roundToInt()}%)"
        barometer.text = s.pressureHpa?.let { "%.1f hPa".format(it) } ?: "–"
        idleSensor.text = if (s.vibrationActive) "Sampling (parked)" else "Off (moving or not recording)"
        vibration.text = s.lastVibrationStd?.let { std -> "%.3f m/s²".format(std) + (s.lastVibrationPeakHz?.let { " · %.1f Hz".format(it) } ?: "") } ?: "–"
        cruise.text = if (settings.cruiseThinning) "On · %,d rows skipped".format(s.cruiseDropped) else "Off"
    }

    private fun renderAlerts(s: LoggerStatus) {
        val msgs = listOfNotNull(s.problem) + s.warnings
        alerts.removeAllViews()
        for (m in msgs) {
            alerts.addView(ui.text(m, 14.5f, Palette.BAD).apply {
                background = ui.rounded(Palette.BAD_TINT, 12)
                setPadding(dp(14), dp(12), dp(14), dp(12))
                layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(12) }
            })
        }
    }

    private fun renderWeather(s: LoggerStatus, now: Long) {
        if (!settings.logWeather) {
            wxMain.text = "Off"
            wxSub.text = "Turn on \"Log the weather\" in Settings."
            return
        }
        val w = s.lastWeather
        if (w == null) {
            wxMain.text = "No reading yet"
            wxSub.text = "One reading every 15 minutes while recording."
        } else {
            val f = w.tempC?.let { "%.0f°F".format(it * 9 / 5 + 32) } ?: "–"
            val wind = w.windMps?.let { "%.0f mph".format(it / MPS_PER_MPH) } ?: "–"
            val from = w.windDirDeg?.let { " from " + COMPASS[((it / 45.0).roundToInt() % 8 + 8) % 8] } ?: ""
            wxMain.text = "$f · wind $wind$from"
            val extra = listOfNotNull(
                w.gustMps?.let { "gusts %.0f mph".format(it / MPS_PER_MPH) },
                if ((w.snowCm ?: 0.0) > 0.0) "snow" else if ((w.precipMm ?: 0.0) > 0.0) "rain" else null,
            ).joinToString(" · ")
            wxSub.text = (if (extra.isEmpty()) "" else "$extra · ") + "updated ${ago(now - w.tsMs)} · Open-Meteo"
        }
        s.lastWeatherProblem?.let { wxSub.text = "${wxSub.text}\nLast try failed: $it" }
    }

    private fun ago(ms: Long): String = when {
        ms < 0 -> "just now"
        ms < 90_000 -> "${ms / 1000} s ago"
        ms < 90 * 60_000 -> "${ms / 60_000} min ago"
        else -> "%.1f h ago".format(ms / 3_600_000.0)
    }

    companion object {
        private val COMPASS = listOf("N", "NE", "E", "SE", "S", "SW", "W", "NW")
        private const val MPS_PER_MPH = 0.44704
        private const val M_PER_FT = 0.3048
    }
}
