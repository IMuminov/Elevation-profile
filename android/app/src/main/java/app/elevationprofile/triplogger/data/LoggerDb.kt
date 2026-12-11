package app.elevationprofile.triplogger.data

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import app.elevationprofile.triplogger.core.Fix
import app.elevationprofile.triplogger.core.Housekeeping
import app.elevationprofile.triplogger.core.LogEvent
import app.elevationprofile.triplogger.core.MotionSecond
import app.elevationprofile.triplogger.core.Vec3
import app.elevationprofile.triplogger.core.VibrationSummary
import app.elevationprofile.triplogger.core.WeatherReading

/**
 * Everything recorded, kept on the phone until uploaded (and for [Housekeeping.UPLOADED_KEEP_DAYS] after).
 * Rows that were never uploaded are never deleted.
 * Version 2 added the `vibration` table (stationary engine-vibration summaries); version 3 the motion `hnd` flag;
 * version 4 the `weather` table (live readings every 15 minutes).
 */
class LoggerDb private constructor(context: Context) : SQLiteOpenHelper(context, "triplogger.db", null, 4) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """CREATE TABLE points (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, el INTEGER NOT NULL,
               lng REAL NOT NULL, lat REAL NOT NULL, alt REAL, spd REAL, brg REAL, hacc REAL, vacc REAL, sacc REAL,
               prs REAL, up INTEGER NOT NULL DEFAULT 0)""",
        )
        db.execSQL(
            """CREATE TABLE motion (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, n INTEGER NOT NULL,
               lx REAL, ly REAL, lz REAL, gx REAL, gy REAL, gz REAL, lon REAL, lat REAL, vrt REAL,
               lmax REAL, lmin REAL, latmax REAL, vstd REAL, up INTEGER NOT NULL DEFAULT 0,
               hnd INTEGER NOT NULL DEFAULT 0)""",
        )
        db.execSQL(
            """CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, type TEXT NOT NULL,
               detail TEXT NOT NULL, up INTEGER NOT NULL DEFAULT 0)""",
        )
        for (t in listOf("points", "motion", "events")) indexes(db, t)
        createVibration(db)
        createWeather(db)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) createVibration(db)
        if (oldVersion < 3) db.execSQL("ALTER TABLE motion ADD COLUMN hnd INTEGER NOT NULL DEFAULT 0")
        if (oldVersion < 4) createWeather(db)
    }

    private fun createWeather(db: SQLiteDatabase) {
        db.execSQL(
            """CREATE TABLE weather (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, vts INTEGER, ivl INTEGER,
               lng REAL NOT NULL, lat REAL NOT NULL, tmp REAL, rh REAL, prs REAL, wspd REAL, wdir REAL, gust REAL,
               pcp REAL, rain REAL, snow REAL, code INTEGER, up INTEGER NOT NULL DEFAULT 0)""",
        )
        indexes(db, "weather")
    }

    private fun createVibration(db: SQLiteDatabase) {
        db.execSQL(
            """CREATE TABLE vibration (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, n INTEGER NOT NULL,
               rate REAL NOT NULL, std REAL NOT NULL, blo REAL, bmid REAL, bhi REAL, pkhz REAL, pkamp REAL,
               up INTEGER NOT NULL DEFAULT 0)""",
        )
        indexes(db, "vibration")
    }

    private fun indexes(db: SQLiteDatabase, t: String) {
        db.execSQL("CREATE INDEX ${t}_up ON $t (up, id)")
        db.execSQL("CREATE INDEX ${t}_ts ON $t (ts)")
    }

    fun insertAll(
        points: List<Fix>,
        motion: List<MotionSecond>,
        events: List<LogEvent>,
        vibration: List<VibrationSummary> = emptyList(),
        weather: List<WeatherReading> = emptyList(),
    ) {
        if (points.isEmpty() && motion.isEmpty() && events.isEmpty() && vibration.isEmpty() && weather.isEmpty()) return
        val db = writableDatabase
        db.beginTransaction()
        try {
            for (p in points) db.insertOrThrow("points", null, pointValues(p))
            for (m in motion) db.insertOrThrow("motion", null, motionValues(m))
            for (e in events) {
                db.insertOrThrow(
                    "events", null,
                    ContentValues().apply { put("ts", e.tsMs); put("type", e.type); put("detail", e.detail) },
                )
            }
            for (v in vibration) db.insertOrThrow("vibration", null, vibrationValues(v))
            for (w in weather) db.insertOrThrow("weather", null, weatherValues(w))
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    data class Pending<T>(val maxId: Long, val rows: List<T>)

    fun pendingPoints(limit: Int) = pending("points", limit, ::readPoint)
    fun pendingMotion(limit: Int) = pending("motion", limit, ::readMotion)
    fun pendingEvents(limit: Int) = pending("events", limit, ::readEvent)
    fun pendingVibration(limit: Int) = pending("vibration", limit, ::readVibration)
    fun pendingWeather(limit: Int) = pending("weather", limit, ::readWeather)

    fun markUploaded(table: String, maxId: Long) {
        require(table in TABLES)
        writableDatabase.execSQL("UPDATE $table SET up = 1 WHERE up = 0 AND id <= ?", arrayOf<Any>(maxId))
    }

    fun pendingCount(): Long = TABLES.sumOf { count("SELECT COUNT(*) FROM $it WHERE up = 0") }

    fun pointCountSince(tsMs: Long): Long = count("SELECT COUNT(*) FROM points WHERE ts >= $tsMs")

    fun pointsBetween(fromMs: Long, toMs: Long): List<Fix> =
        query("SELECT * FROM points WHERE ts >= ? AND ts < ? ORDER BY ts", fromMs, toMs, ::readPoint)

    fun motionBetween(fromMs: Long, toMs: Long): List<MotionSecond> =
        query("SELECT * FROM motion WHERE ts >= ? AND ts < ? ORDER BY ts", fromMs, toMs, ::readMotion)

    fun eventsBetween(fromMs: Long, toMs: Long): List<LogEvent> =
        query("SELECT * FROM events WHERE ts >= ? AND ts < ? ORDER BY ts", fromMs, toMs, ::readEvent)

    fun vibrationBetween(fromMs: Long, toMs: Long): List<VibrationSummary> =
        query("SELECT * FROM vibration WHERE ts >= ? AND ts < ? ORDER BY ts", fromMs, toMs, ::readVibration)

    fun weatherBetween(fromMs: Long, toMs: Long): List<WeatherReading> =
        query("SELECT * FROM weather WHERE ts >= ? AND ts < ? ORDER BY ts", fromMs, toMs, ::readWeather)

    /** The newest stored weather reading, or null (the service starts its 15-minute clock from it). */
    fun lastWeather(): WeatherReading? =
        readableDatabase.rawQuery("SELECT * FROM weather ORDER BY ts DESC LIMIT 1", null).use { c ->
            if (c.moveToFirst()) readWeather(c) else null
        }

    /** Deletes uploaded rows older than [uploadedBeforeMs]. Rows never uploaded are kept whatever their age. */
    fun prune(uploadedBeforeMs: Long) {
        val db = writableDatabase
        for (t in TABLES) db.execSQL("DELETE FROM $t WHERE up = 1 AND ts < ?", arrayOf<Any>(uploadedBeforeMs))
    }

    /** Time of the oldest row still waiting to upload, or null. */
    fun oldestPendingMs(): Long? = TABLES.mapNotNull { t ->
        readableDatabase.rawQuery("SELECT MIN(ts) FROM $t WHERE up = 0", null).use { c ->
            if (c.moveToFirst() && !c.isNull(0)) c.getLong(0) else null
        }
    }.minOrNull()

    private fun count(sql: String): Long = readableDatabase.rawQuery(sql, null).use { c -> if (c.moveToFirst()) c.getLong(0) else 0 }

    private fun <T> pending(table: String, limit: Int, read: (Cursor) -> T): Pending<T> {
        var maxId = -1L
        val rows = ArrayList<T>()
        readableDatabase.rawQuery("SELECT * FROM $table WHERE up = 0 ORDER BY id LIMIT $limit", null).use { c ->
            val idCol = c.getColumnIndexOrThrow("id")
            while (c.moveToNext()) {
                maxId = c.getLong(idCol)
                rows.add(read(c))
            }
        }
        return Pending(maxId, rows)
    }

    private fun <T> query(sql: String, from: Long, to: Long, read: (Cursor) -> T): List<T> {
        val rows = ArrayList<T>()
        readableDatabase.rawQuery(sql, arrayOf(from.toString(), to.toString())).use { c -> while (c.moveToNext()) rows.add(read(c)) }
        return rows
    }

    private fun pointValues(p: Fix) = ContentValues().apply {
        put("ts", p.tsMs); put("el", p.elapsedNanos); put("lng", p.lng); put("lat", p.lat)
        put("alt", p.altM); put("spd", p.speedMps); put("brg", p.bearingDeg); put("hacc", p.hAccM)
        put("vacc", p.vAccM); put("sacc", p.speedAccMps); put("prs", p.pressureHpa)
    }

    private fun motionValues(m: MotionSecond) = ContentValues().apply {
        put("ts", m.tsMs); put("n", m.samples)
        put("lx", m.linear.x); put("ly", m.linear.y); put("lz", m.linear.z)
        put("gx", m.gravity.x); put("gy", m.gravity.y); put("gz", m.gravity.z)
        put("lon", m.longitudinal); put("lat", m.lateral); put("vrt", m.vertical)
        put("lmax", m.longMax); put("lmin", m.longMin); put("latmax", m.latAbsMax); put("vstd", m.vertStd)
        put("hnd", if (m.handled) 1 else 0)
    }

    private fun vibrationValues(v: VibrationSummary) = ContentValues().apply {
        put("ts", v.tsMs); put("n", v.samples); put("rate", v.rateHz); put("std", v.magStd)
        put("blo", v.bandLow); put("bmid", v.bandMid); put("bhi", v.bandHigh); put("pkhz", v.peakHz); put("pkamp", v.peakAmp)
    }

    private fun weatherValues(w: WeatherReading) = ContentValues().apply {
        put("ts", w.tsMs); put("vts", w.validMs); put("ivl", w.intervalS); put("lng", w.lng); put("lat", w.lat)
        put("tmp", w.tempC); put("rh", w.rhPct); put("prs", w.pressureHpa); put("wspd", w.windMps); put("wdir", w.windDirDeg)
        put("gust", w.gustMps); put("pcp", w.precipMm); put("rain", w.rainMm); put("snow", w.snowCm); put("code", w.code)
    }

    private fun Cursor.d(name: String): Double? = getColumnIndexOrThrow(name).let { i -> if (isNull(i)) null else getDouble(i) }
    private fun Cursor.dd(name: String): Double = d(name) ?: 0.0
    private fun Cursor.l(name: String): Long = getLong(getColumnIndexOrThrow(name))

    private fun readPoint(c: Cursor) = Fix(
        tsMs = c.l("ts"), elapsedNanos = c.l("el"), lng = c.dd("lng"), lat = c.dd("lat"), altM = c.d("alt"),
        speedMps = c.d("spd"), bearingDeg = c.d("brg"), hAccM = c.d("hacc"), vAccM = c.d("vacc"),
        speedAccMps = c.d("sacc"), pressureHpa = c.d("prs"),
    )

    private fun readMotion(c: Cursor) = MotionSecond(
        tsMs = c.l("ts"), samples = c.l("n").toInt(),
        linear = Vec3(c.dd("lx"), c.dd("ly"), c.dd("lz")), gravity = Vec3(c.dd("gx"), c.dd("gy"), c.dd("gz")),
        longitudinal = c.d("lon"), lateral = c.d("lat"), vertical = c.dd("vrt"),
        longMax = c.d("lmax"), longMin = c.d("lmin"), latAbsMax = c.d("latmax"), vertStd = c.dd("vstd"),
        handled = c.getInt(c.getColumnIndexOrThrow("hnd")) != 0,
    )

    private fun readEvent(c: Cursor) = LogEvent(
        tsMs = c.l("ts"),
        type = c.getString(c.getColumnIndexOrThrow("type")),
        detail = c.getString(c.getColumnIndexOrThrow("detail")),
    )

    private fun readVibration(c: Cursor) = VibrationSummary(
        tsMs = c.l("ts"), samples = c.l("n").toInt(), rateHz = c.dd("rate"), magStd = c.dd("std"),
        bandLow = c.d("blo"), bandMid = c.d("bmid"), bandHigh = c.d("bhi"), peakHz = c.d("pkhz"), peakAmp = c.d("pkamp"),
    )

    private fun Cursor.ln(name: String): Long? = getColumnIndexOrThrow(name).let { i -> if (isNull(i)) null else getLong(i) }

    private fun readWeather(c: Cursor) = WeatherReading(
        tsMs = c.l("ts"), validMs = c.ln("vts"), intervalS = c.ln("ivl")?.toInt(), lng = c.dd("lng"), lat = c.dd("lat"),
        tempC = c.d("tmp"), rhPct = c.d("rh"), pressureHpa = c.d("prs"), windMps = c.d("wspd"), windDirDeg = c.d("wdir"),
        gustMps = c.d("gust"), precipMm = c.d("pcp"), rainMm = c.d("rain"), snowCm = c.d("snow"), code = c.ln("code")?.toInt(),
    )

    companion object {
        val TABLES = listOf("points", "motion", "events", "vibration", "weather")
        const val UPLOADED_KEEP_MS = Housekeeping.UPLOADED_KEEP_DAYS * Housekeeping.DAY_MS

        @Volatile private var instance: LoggerDb? = null

        fun get(context: Context): LoggerDb =
            instance ?: synchronized(this) { instance ?: LoggerDb(context.applicationContext).also { instance = it } }
    }
}
