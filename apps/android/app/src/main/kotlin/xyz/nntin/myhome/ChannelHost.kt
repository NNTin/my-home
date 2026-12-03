package xyz.nntin.myhome

import android.content.ComponentName
import android.content.Context
import android.net.Uri
import android.os.Bundle
import androidx.browser.customtabs.CustomTabsCallback
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsService
import androidx.browser.customtabs.CustomTabsServiceConnection
import androidx.browser.customtabs.CustomTabsSession
import xyz.nntin.myhome.bridge.AppHost
import xyz.nntin.myhome.bridge.Bridge

object ChannelHost {
    private val origin: Uri = Uri.parse(BuildConfig.ORIGIN)
    private var connection: CustomTabsServiceConnection? = null
    private var session: CustomTabsSession? = null
    private var validated = false

    @Synchronized
    fun connect(
        context: Context,
        provider: String,
        onSession: (CustomTabsSession?) -> Unit,
    ) {
        val held = session
        if (held != null) {
            onSession(held)
            return
        }
        val app = context.applicationContext
        val bridge = Bridge(AppHost(app, provider))
        val made =
            object : CustomTabsServiceConnection() {
                override fun onCustomTabsServiceConnected(
                    name: ComponentName,
                    client: CustomTabsClient,
                ) {
                    client.warmup(0L)
                    val created = client.newSession(callback(bridge))
                    remember(created)
                    created?.validateRelationship(CustomTabsService.RELATION_USE_AS_ORIGIN, origin, null)
                    onSession(created)
                }

                override fun onServiceDisconnected(name: ComponentName) {
                    forget()
                }
            }
        connection = made
        if (!CustomTabsClient.bindCustomTabsService(app, provider, made)) {
            forget()
            onSession(null)
        }
    }

    @Synchronized
    private fun remember(created: CustomTabsSession?) {
        session = created
        validated = false
    }

    @Synchronized
    private fun forget() {
        connection = null
        session = null
        validated = false
    }

    private fun callback(bridge: Bridge) =
        object : CustomTabsCallback() {
            override fun onRelationshipValidationResult(
                relation: Int,
                requestedOrigin: Uri,
                result: Boolean,
                extras: Bundle?,
            ) {
                validated = result
            }

            override fun onNavigationEvent(
                navigationEvent: Int,
                extras: Bundle?,
            ) {
                if (navigationEvent == NAVIGATION_FINISHED && validated) {
                    session?.requestPostMessageChannel(origin, origin, Bundle())
                }
            }

            override fun onMessageChannelReady(extras: Bundle?) {
                session?.postMessage(Bridge.HELLO, null)
            }

            override fun onPostMessage(
                message: String,
                extras: Bundle?,
            ) {
                val answer = bridge.answer(message) ?: return
                session?.postMessage(answer, null)
            }
        }
}
