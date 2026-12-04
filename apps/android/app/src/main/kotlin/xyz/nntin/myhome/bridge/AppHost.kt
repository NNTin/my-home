package xyz.nntin.myhome.bridge

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject
import xyz.nntin.myhome.BuildConfig
import xyz.nntin.myhome.camera.DevicePreferences

class AppHost(
    private val context: Context,
    private val browser: String?,
    private val ledger: Ledger,
    private val steps: () -> List<String>,
) : BridgeHost {
    override fun appInfo(methods: List<String>): JSONObject {
        val network = context.checkSelfPermission(Manifest.permission.INTERNET) == PackageManager.PERMISSION_GRANTED
        val vision =
            JSONObject()
                .put("library", "mlkit")
                .put("detector", BuildConfig.MLKIT_DETECTOR)
                .put("labeler", BuildConfig.MLKIT_LABELER)
        return JSONObject()
            .put("environment", BuildConfig.ENVIRONMENT)
            .put("applicationId", context.packageName)
            .put("versionCode", BuildConfig.VERSION_CODE)
            .put("versionName", BuildConfig.VERSION_NAME)
            .put("protocol", JSONObject().put("min", 1).put("max", BuildConfig.BRIDGE_PROTOCOL))
            .put("methods", JSONArray(methods))
            .put("android", JSONObject().put("sdk", Build.VERSION.SDK_INT).put("release", Build.VERSION.RELEASE))
            .put("browser", browserInfo())
            .put("networkPermission", network)
            .put("vision", vision)
    }

    override fun prepareCapture(principal: String?): JSONObject {
        val (id, nonce) = ledger.prepare(SystemClock.elapsedRealtime(), principal)
        return JSONObject()
            .put("operationId", id)
            .put("expiresInMs", Rules.PREPARED_MS)
            .put("launchUrl", Rules.launchUrl(nonce, BuildConfig.INTENT_SCHEME, context.packageName))
    }

    override fun captures(): JSONObject = JSONObject().put("captures", ledger.list(SystemClock.elapsedRealtime()))

    override fun thermal(): JSONObject = JSONObject().put("status", thermalNow(context))

    override fun log(): JSONObject = JSONObject().put("lines", JSONArray(steps()))

    override fun show(categories: List<String>) {
        DevicePreferences(context).show = categories
    }

    private fun browserInfo(): Any {
        val name = browser ?: return JSONObject.NULL
        val version =
            try {
                context.packageManager.getPackageInfo(name, 0).versionName ?: "unknown"
            } catch (_: PackageManager.NameNotFoundException) {
                "unknown"
            }
        return JSONObject().put("package", name).put("version", version)
    }

    companion object {
        fun thermalNow(context: Context): String {
            val power = context.getSystemService(PowerManager::class.java) ?: return "unknown"
            return Rules.thermalName(power.currentThermalStatus)
        }
    }
}
