package xyz.nntin.myhome

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.browser.customtabs.CustomTabsIntent
import androidx.browser.customtabs.CustomTabsSession
import androidx.browser.trusted.TrustedWebActivityIntentBuilder
import com.google.androidbrowserhelper.trusted.TwaProviderPicker

class LauncherActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val url = Uri.parse(LaunchRoute.resolve(BuildConfig.ORIGIN, intent?.dataString))
        val picked = TwaProviderPicker.pickProvider(packageManager)
        val provider = picked.provider
        if (provider == null) {
            finish()
            return
        }
        if (picked.launchMode == TwaProviderPicker.LaunchMode.BROWSER) {
            openIn(provider, url)
            finish()
            return
        }
        val trusted = picked.launchMode == TwaProviderPicker.LaunchMode.TRUSTED_WEB_ACTIVITY
        ChannelHost.connect(this, provider) { session -> runOnUiThread { launch(session, trusted, provider, url) } }
    }

    private fun launch(
        session: CustomTabsSession?,
        trusted: Boolean,
        provider: String,
        url: Uri,
    ) {
        if (isFinishing || isDestroyed) return
        when {
            session == null -> openIn(provider, url)
            trusted -> TrustedWebActivityIntentBuilder(url).build(session).launchTrustedWebActivity(this)
            else -> CustomTabsIntent.Builder(session).build().launchUrl(this, url)
        }
        finish()
    }

    private fun openIn(
        provider: String,
        url: Uri,
    ) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, url).setPackage(provider))
        } catch (_: ActivityNotFoundException) {
            return
        }
    }
}
