package app.elevationprofile.triplogger.core

import java.math.BigDecimal
import java.math.RoundingMode

/** Minimal JSON writing (org.json is not usable in plain JVM unit tests). */
object Json {
    fun num(v: Double?, decimals: Int): String {
        if (v == null || v.isNaN() || v.isInfinite()) return "null"
        val s = BigDecimal(v).setScale(decimals, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString()
        return if (s == "-0") "0" else s
    }

    fun str(v: String): String {
        val sb = StringBuilder("\"")
        for (c in v) {
            when {
                c == '"' -> sb.append("\\\"")
                c == '\\' -> sb.append("\\\\")
                c == '\n' -> sb.append("\\n")
                c == '\r' -> sb.append("\\r")
                c == '\t' -> sb.append("\\t")
                c < ' ' -> sb.append(String.format("\\u%04x", c.code))
                else -> sb.append(c)
            }
        }
        return sb.append('"').toString()
    }
}
