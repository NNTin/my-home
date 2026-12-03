package xyz.nntin.myhome

import android.content.ComponentName
import android.content.Context
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import androidx.browser.customtabs.CustomTabsCallback
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsService
import androidx.browser.customtabs.CustomTabsServiceConnection
import androidx.browser.customtabs.CustomTabsSession
import xyz.nntin.myhome.bridge.AppHost
import xyz.nntin.myhome.bridge.Bridge
import xyz.nntin.myhome.bridge.FileTransfers
import xyz.nntin.myhome.bridge.Ledger
import xyz.nntin.myhome.bridge.Session
import xyz.nntin.myhome.bridge.SurfaceBundles
import xyz.nntin.myhome.drafts.Drafts
import xyz.nntin.myhome.drafts.SqliteDraftStore
import java.io.File
import java.security.SecureRandom
import java.util.UUID

object ChannelHost {
    private val origin: Uri = Uri.parse(BuildConfig.ORIGIN)
    private var connection: CustomTabsServiceConnection? = null
    private var session: CustomTabsSession? = null

    @Volatile private var gate = ChannelGate()

    @Synchronized
    fun connect(
        context: Context,
        provider: String,
        onSession: (CustomTabsSession?) -> Unit,
    ) {
        val held = session
        if (held != null) {
            if (gate.needsValidation) validate(held)
            onSession(held)
            return
        }
        val app = context.applicationContext
        val session =
            Session(
                BuildConfig.ENVIRONMENT,
                Session.keysOf(BuildConfig.ACCEPTED_CONTEXT_KEYS),
                SystemClock::elapsedRealtime,
            ) { Bridge.hex(ByteArray(16).also { SecureRandom().nextBytes(it) }) }
        val transfers = FileTransfers(File(app.filesDir, "transfers")) { UUID.randomUUID().toString() }
        val drafts =
            Drafts(
                SqliteDraftStore(Ledger(app)),
                File(app.filesDir, "drafts"),
                transfers,
                BuildConfig.ENVIRONMENT,
                System::currentTimeMillis,
            )
        val surfaces = SurfaceBundles(File(app.filesDir, "surfaces"))
        val bridge = Bridge(AppHost(app, provider), session, transfers, drafts, surfaces)
        val made =
            object : CustomTabsServiceConnection() {
                override fun onCustomTabsServiceConnected(
                    name: ComponentName,
                    client: CustomTabsClient,
                ) {
                    client.warmup(0L)
                    val created = client.newSession(callback(bridge))
                    remember(created)
                    if (created != null) validate(created)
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
        gate = ChannelGate()
    }

    @Synchronized
    private fun forget() {
        connection = null
        session = null
        gate = ChannelGate()
    }

    private fun validate(held: CustomTabsSession) {
        held.validateRelationship(CustomTabsService.RELATION_USE_AS_ORIGIN, origin, null)
    }

    private fun requestChannel() {
        session?.requestPostMessageChannel(origin, origin, Bundle())
    }

    private fun callback(bridge: Bridge) =
        object : CustomTabsCallback() {
            override fun onRelationshipValidationResult(
                relation: Int,
                requestedOrigin: Uri,
                result: Boolean,
                extras: Bundle?,
            ) {
                if (gate.validation(result)) requestChannel()
            }

            override fun onNavigationEvent(
                navigationEvent: Int,
                extras: Bundle?,
            ) {
                if (navigationEvent == NAVIGATION_FINISHED && gate.navigationFinished()) requestChannel()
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
