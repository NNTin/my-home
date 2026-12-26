package xyz.nntin.myhome

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.graphics.Typeface
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

class LogActivity : Activity() {
    private var report = ""

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val shown =
            TextView(this).apply {
                typeface = Typeface.MONOSPACE
                setTextIsSelectable(true)
                setPadding(PADDING, PADDING, PADDING, PADDING)
            }
        val copy =
            Button(this).apply {
                setText(R.string.log_copy)
                setOnClickListener { copy(report) }
            }
        val column =
            LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                fitsSystemWindows = true
                addView(copy)
                addView(ScrollView(context).apply { addView(shown) })
            }
        setContentView(column)
        if (ChannelHost.log.started) {
            show(shown, true, ChannelHost.log.lines())
        } else {
            ChannelHost.earlier { kept -> runOnUiThread { show(shown, false, kept) } }
        }
    }

    private fun show(
        shown: TextView,
        fromThisProcess: Boolean,
        steps: List<String>,
    ) {
        report =
            ChannelReport.text(
                app = "${BuildConfig.APPLICATION_ID} ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})",
                fromThisProcess = fromThisProcess,
                steps = steps,
            )
        shown.text = report
    }

    private fun copy(report: String) {
        val clipboard = getSystemService(ClipboardManager::class.java) ?: return
        clipboard.setPrimaryClip(ClipData.newPlainText(getString(R.string.shortcut_log_long), report))
    }

    private companion object {
        const val PADDING = 32
    }
}
