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
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val report = report()
        val shown =
            TextView(this).apply {
                text = report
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
    }

    private fun report(): String {
        val now = ChannelHost.log.lines()
        val steps = now.ifEmpty { ChannelHost.earlier(this) }
        return ChannelReport.text(
            app = "${BuildConfig.APPLICATION_ID} ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})",
            fromThisProcess = now.isNotEmpty(),
            steps = steps,
        )
    }

    private fun copy(report: String) {
        val clipboard = getSystemService(ClipboardManager::class.java) ?: return
        clipboard.setPrimaryClip(ClipData.newPlainText(getString(R.string.shortcut_log_long), report))
    }

    private companion object {
        const val PADDING = 32
    }
}
