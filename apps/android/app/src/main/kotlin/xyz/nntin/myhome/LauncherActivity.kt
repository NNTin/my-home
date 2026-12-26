package xyz.nntin.myhome

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.widget.ImageView
import androidx.browser.customtabs.CustomTabsIntent
import androidx.browser.customtabs.CustomTabsService
import androidx.browser.customtabs.CustomTabsSession
import androidx.browser.trusted.TrustedWebActivityIntentBuilder
import com.google.androidbrowserhelper.trusted.TwaProviderPicker
import com.google.androidbrowserhelper.trusted.splashscreens.PwaWrapperSplashScreenStrategy

class LauncherActivity : Activity() {
    private var splash: PwaWrapperSplashScreenStrategy? = null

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
        val builder = TrustedWebActivityIntentBuilder(url)
        if (choice.trusted) splash = splashOf().also { it.onTwaLaunchInitiated(provider, builder) }
        ChannelHost.connect(this, provider) { session ->
            runOnUiThread { launch(session, provider, builder) }
        }
    }

    override fun onStop() {
        super.onStop()
        ChannelHost.flush()
    }

    override fun onDestroy() {
        super.onDestroy()
        splash?.destroy()
    }

    private fun splashOf() =
        PwaWrapperSplashScreenStrategy(
            this,
            R.drawable.splash_card,
            getColor(R.color.splash_background),
            ImageView.ScaleType.CENTER,
            null,
            SPLASH_FADE_MS,
            "${BuildConfig.APPLICATION_ID}.splash",
            true,
        )

    private fun offersTrustedWebActivity(name: String): Boolean {
        val service = Intent(CustomTabsService.ACTION_CUSTOM_TABS_CONNECTION).setPackage(name)
        val flags = PackageManager.ResolveInfoFlags.of(PackageManager.GET_RESOLVED_FILTER.toLong())
        val found = packageManager.resolveService(service, flags) ?: return false
        return found.filter?.hasCategory(CustomTabsService.TRUSTED_WEB_ACTIVITY_CATEGORY) == true
    }

    private fun launch(
        session: CustomTabsSession?,
        provider: String,
        builder: TrustedWebActivityIntentBuilder,
    ) {
        val shown = splash
        if (session == null) {
            open("as a plain browser page, which has no channel") { openIn(provider, builder.uri) }
        } else if (shown == null) {
            open("as a custom tab") { CustomTabsIntent.Builder(session).build().launchUrl(this, builder.uri) }
        } else {
            shown.configureTwaBuilder(builder, session) {
                open("as a trusted web activity") { builder.build(session).launchTrustedWebActivity(this) }
            }
        }
    }

    private fun open(
        how: String,
        opening: () -> Unit,
    ) {
        if (isFinishing || isDestroyed) return
        ChannelHost.note("opened: $how")
        opening()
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

    private companion object {
        const val SPLASH_FADE_MS = 300
    }
}
