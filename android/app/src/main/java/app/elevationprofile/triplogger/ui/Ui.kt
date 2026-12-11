package app.elevationprofile.triplogger.ui

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.roundToInt

/** The app's colours: the icon's blue, calm greys, and green / amber / red for states. */
object Palette {
    const val BG = 0xFFF2F4F7.toInt()
    const val CARD = 0xFFFFFFFF.toInt()
    const val INK = 0xFF1B2430.toInt()
    const val MUTED = 0xFF5E6A78.toInt()
    const val LINE = 0xFFE2E7ED.toInt()
    const val PRIMARY = 0xFF1F5E8C.toInt()
    const val PRIMARY_TINT = 0xFFE4EEF6.toInt()
    const val OK = 0xFF2E7D32.toInt()
    const val OK_TINT = 0xFFE6F4E7.toInt()
    const val WARN = 0xFFA15C00.toInt()
    const val WARN_TINT = 0xFFFFF2DE.toInt()
    const val BAD = 0xFFC62828.toInt()
    const val BAD_TINT = 0xFFFDE9E7.toInt()
    const val ON_COLOR = 0xFFFFFFFF.toInt()
}

/** Small view factories for the one code-built screen (no layout files, no libraries). */
class Ui(private val ctx: Context) {
    fun dp(v: Int) = (v * ctx.resources.displayMetrics.density).roundToInt()

    fun rounded(fill: Int, radiusDp: Int = 14, stroke: Int? = null): GradientDrawable = GradientDrawable().apply {
        setColor(fill)
        cornerRadius = dp(radiusDp).toFloat()
        if (stroke != null) setStroke(dp(1), stroke)
    }

    private fun pressable(bg: Drawable, radiusDp: Int): Drawable =
        RippleDrawable(ColorStateList.valueOf(0x22000000), bg, rounded(0xFF000000.toInt(), radiusDp))

    fun text(s: CharSequence = "", sizeSp: Float = 15f, color: Int = Palette.INK, bold: Boolean = false) = TextView(ctx).apply {
        text = s
        textSize = sizeSp
        setTextColor(color)
        if (bold) setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL))
    }

    fun column(): LinearLayout = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }

    fun row(): LinearLayout = LinearLayout(ctx).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        isBaselineAligned = false // baseline alignment shifts side-by-side buttons down and clips their bottoms
    }

    /** A white rounded card with a title (and an optional hint under it); add content to the returned body. */
    fun card(parent: LinearLayout, title: String?, hint: String? = null): LinearLayout {
        val card = column().apply {
            background = rounded(Palette.CARD, 16, Palette.LINE)
            setPadding(dp(16), dp(14), dp(16), dp(14))
            layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(12) }
        }
        if (title != null) card.addView(text(title, 17f, Palette.INK, bold = true))
        if (hint != null) card.addView(text(hint, 13.5f, Palette.MUTED).apply { setPadding(0, dp(2), 0, dp(4)) })
        parent.addView(card)
        return card
    }

    fun spacer(hDp: Int) = View(ctx).apply { layoutParams = LinearLayout.LayoutParams(1, dp(hDp)) }

    private fun baseButton(label: String, onClick: () -> Unit) = Button(ctx).apply {
        text = label
        isAllCaps = false
        textSize = 15.5f
        stateListAnimator = null
        minHeight = dp(48)
        minimumHeight = dp(48)
        setPadding(dp(14), dp(10), dp(14), dp(10))
        layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(8) }
        setOnClickListener { onClick() }
    }

    /** The main action: filled blue. */
    fun primaryButton(label: String, onClick: () -> Unit) = baseButton(label, onClick).apply {
        setTextColor(Palette.ON_COLOR)
        setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL))
        background = pressable(rounded(Palette.PRIMARY, 12), 12)
    }

    /** Everything else: a light blue tonal button. */
    fun button(label: String, onClick: () -> Unit) = baseButton(label, onClick).apply {
        setTextColor(Palette.PRIMARY)
        background = pressable(rounded(Palette.PRIMARY_TINT, 12), 12)
    }

    /** A large coloured button (the engine labels), sharing a row with weight 1. */
    fun bigButton(label: String, color: Int, onClick: () -> Unit) = baseButton(label, onClick).apply {
        textSize = 20f
        setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL))
        setTextColor(Palette.ON_COLOR)
        background = pressable(rounded(color, 14), 14)
        minHeight = dp(84)
        minimumHeight = dp(84)
        layoutParams = LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f).apply { setMargins(dp(4), 0, dp(4), 0) }
    }

    /** Two views side by side, half the width each. */
    fun pair(a: View, b: View): LinearLayout = row().apply {
        // spacing above goes on the row: a child's top margin in a horizontal row clips the child's bottom
        setPadding(0, dp(8), 0, 0)
        for ((i, v) in listOf(a, b).withIndex()) {
            v.layoutParams = LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f).apply {
                if (i == 0) marginEnd = dp(4) else marginStart = dp(4)
            }
            addView(v)
        }
    }

    /** A rounded label with a tinted background ("Recording", "All set"). */
    fun pill(s: String, fg: Int, bg: Int) = text(s, 13f, fg, bold = true).apply {
        background = rounded(bg, 999)
        setPadding(dp(10), dp(4), dp(10), dp(4))
    }

    /** A label/value line in a card; returns the value view so it can be updated. */
    fun keyValue(parent: LinearLayout, label: String): TextView {
        val r = row().apply { setPadding(0, dp(7), 0, dp(7)) }
        r.addView(text(label, 14.5f, Palette.MUTED).apply {
            layoutParams = LinearLayout.LayoutParams(0, WRAP_CONTENT, 0.42f)
        })
        val v = text("–", 14.5f, Palette.INK, bold = true).apply {
            gravity = Gravity.END
            layoutParams = LinearLayout.LayoutParams(0, WRAP_CONTENT, 0.58f)
            ellipsize = TextUtils.TruncateAt.END
            maxLines = 3
        }
        r.addView(v)
        parent.addView(r)
        return v
    }

    /** A labelled text input with a soft outline. */
    fun field(parent: LinearLayout, label: String, value: String, type: Int): EditText {
        val input = EditText(ctx).apply {
            setText(value)
            inputType = type
            textSize = 15.5f
            setTextColor(Palette.INK)
            minHeight = dp(48)
            background = rounded(Palette.BG, 10, Palette.LINE)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            id = View.generateViewId()
            layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(4) }
        }
        parent.addView(text(label, 13.5f, Palette.MUTED).apply {
            labelFor = input.id
            setPadding(0, dp(12), 0, 0)
        })
        parent.addView(input)
        return input
    }
}
