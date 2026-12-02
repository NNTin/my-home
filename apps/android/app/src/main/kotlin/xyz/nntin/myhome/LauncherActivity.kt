package xyz.nntin.myhome

import android.net.Uri
import com.google.androidbrowserhelper.trusted.LauncherActivity as TrustedLauncherActivity

class LauncherActivity : TrustedLauncherActivity() {
    override fun getLaunchingUrl(): Uri = Uri.parse(LaunchRoute.resolve(BuildConfig.ORIGIN, intent?.dataString))
}
