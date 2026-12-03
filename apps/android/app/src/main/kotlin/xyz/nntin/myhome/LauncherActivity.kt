package xyz.nntin.myhome

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import androidx.browser.customtabs.CustomTabsIntent
import androidx.browser.customtabs.CustomTabsService
import androidx.browser.customtabs.CustomTabsSession
import androidx.browser.trusted.TrustedWebActivityIntentBuilder
import com.google.androidbrowserhelper.trusted.TwaProviderPicker

class LauncherActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val url = Uri.parse(LaunchRoute.resolve(BuildConfig.ORIGIN, intent?.dataString))
        val picked = TwaProviderPicker.pickProvider(packageManager)
        val pickedTrusted = picked.launchMode == TwaProviderPicker.LaunchMode.TRUSTED_WEB_ACTIVITY
        ChannelHost.note("launch: app ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})")
        ChannelHost.note("default browser: ${picked.provider ?: "none"}, trusted web activity $pickedTrusted")
        val choice = Providers.choose(picked.provider, pickedTrusted, offersTrustedWebActivity(Providers.CHROME))
        ChannelHost.note("browser: ${choice.provider ?: "none"}, ${choice.why}")
        val provider = choice.provider
        if (provider == null) {
            finish()
            return
        }
        if (!choice.trusted && picked.launchMode == TwaProviderPicker.LaunchMode.BROWSER) {
            ChannelHost.note("opened: as a plain browser page, which has no channel")
            openIn(provider, url)
            finish()
            return
        }
        ChannelHost.connect(this, provider) { session ->
            runOnUiThread { launch(session, choice.trusted, provider, url) }
        }
    }

    private fun offersTrustedWebActivity(name: String): Boolean {
        val service = Intent(CustomTabsService.ACTION_CUSTOM_TABS_CONNECTION).setPackage(name)
        val flags = PackageManager.ResolveInfoFlags.of(PackageManager.GET_RESOLVED_FILTER.toLong())
        val found = packageManager.resolveService(service, flags) ?: return false
        return found.filter?.hasCategory(CustomTabsService.TRUSTED_WEB_ACTIVITY_CATEGORY) == true
    }

    private fun launch(
        session: CustomTabsSession?,
        trusted: Boolean,
        provider: String,
        url: Uri,
    ) {
        if (isFinishing || isDestroyed) return
        ChannelHost.note("opened: ${opening(session, trusted)}")
        when {
            session == null -> openIn(provider, url)
            trusted -> TrustedWebActivityIntentBuilder(url).build(session).launchTrustedWebActivity(this)
            else -> CustomTabsIntent.Builder(session).build().launchUrl(this, url)
        }
        finish()
    }

    private fun opening(
        session: CustomTabsSession?,
        trusted: Boolean,
    ): String =
        when {
            session == null -> "as a plain browser page, which has no channel"
            trusted -> "as a trusted web activity"
            else -> "as a custom tab"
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
