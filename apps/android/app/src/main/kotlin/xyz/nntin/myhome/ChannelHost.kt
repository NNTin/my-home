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
import java.io.File
import java.io.IOException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

object ChannelHost {
    private const val LOG_FILE = "channel-log.txt"
    private val origin: Uri = Uri.parse(BuildConfig.ORIGIN)
    private var connection: CustomTabsServiceConnection? = null

    @Volatile private var session: CustomTabsSession? = null

    private val answering: ExecutorService = Executors.newSingleThreadExecutor()

    @Volatile private var gate = ChannelGate()

    @Volatile private var logFile: File? = null

    val log = ChannelLog(kept = ::keep)

    fun note(step: String) = log.add(SystemClock.elapsedRealtime(), step)

    fun earlier(context: Context): List<String> =
        try {
            File(context.filesDir, LOG_FILE).readLines()
        } catch (_: IOException) {
            emptyList()
        }

    private fun keep(lines: List<String>) {
        val file = logFile ?: return
        try {
            file.writeText(lines.joinToString("\n"))
        } catch (_: IOException) {
            return
        }
    }

    @Synchronized
    fun connect(
        context: Context,
        provider: String,
        onSession: (CustomTabsSession?) -> Unit,
    ) {
        val app = context.applicationContext
        logFile = File(app.filesDir, LOG_FILE)
        val held = session
        if (held != null) {
            note("session: the one of this process is used again")
            if (gate.needsValidation) validate(held)
            onSession(held)
            return
        }
        val services = Services.of(app)
        val accepted = services.acceptedKeys.keys.sorted()
        note("context keys accepted: ${if (accepted.isEmpty()) "none" else accepted.joinToString(", ")}")
        val host = AppHost(app, provider, services.ledger, log::lines)
        val bridge =
            Bridge(
                host,
                services.session,
                services.transfers,
                services.drafts,
                services.surfaces,
                services.vision,
                services.live,
            )
        val made =
            object : CustomTabsServiceConnection() {
                override fun onCustomTabsServiceConnected(
                    name: ComponentName,
                    client: CustomTabsClient,
                ) {
                    note("service: connected to ${name.packageName}")
                    note("warm-up: ${client.warmup(0L)}")
                    val created = client.newSession(callback(bridge))
                    note(if (created == null) "session: the browser gave none" else "session: created")
                    remember(created)
                    if (created != null) validate(created)
                    onSession(created)
                }

                override fun onServiceDisconnected(name: ComponentName) {
                    note("service: disconnected from ${name.packageName}")
                    forget()
                }
            }
        connection = made
        if (!CustomTabsClient.bindCustomTabsService(app, provider, made)) {
            note("service: could not bind to $provider")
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
        val asked = held.validateRelationship(CustomTabsService.RELATION_USE_AS_ORIGIN, origin, null)
        note("validation: asked for use as origin, accepted $asked")
    }

    private fun requestChannel() {
        val asked = session?.requestPostMessageChannel(origin, origin, Bundle())
        note("channel: asked, accepted ${asked ?: "no session"}")
    }

    private fun answered(
        bridge: Bridge,
        message: String,
    ) {
        val answer = bridge.answer(message)
        if (answer == null) {
            log.count("message without an answer")
            return
        }
        post("answer", answer)
        log.count("answer to the page")
    }

    private fun post(
        what: String,
        message: String,
    ) {
        val result = session?.postMessage(message, null)
        if (result == CustomTabsService.RESULT_SUCCESS) return
        note("$what: ${result?.let(ChannelLog::posted) ?: "no session"}")
    }

    private fun callback(bridge: Bridge) =
        object : CustomTabsCallback() {
            override fun onRelationshipValidationResult(
                relation: Int,
                requestedOrigin: Uri,
                result: Boolean,
                extras: Bundle?,
            ) {
                note("validation: result $result for relation $relation")
                if (gate.validation(result)) requestChannel()
            }

            override fun onNavigationEvent(
                navigationEvent: Int,
                extras: Bundle?,
            ) {
                note("navigation: ${ChannelLog.navigation(navigationEvent)}")
                if (navigationEvent == NAVIGATION_FINISHED && gate.navigationFinished()) requestChannel()
            }

            override fun onMessageChannelReady(extras: Bundle?) {
                note("channel: ready")
                post("hello", Bridge.HELLO)
                log.count("hello to the page")
            }

            override fun onPostMessage(
                message: String,
                extras: Bundle?,
            ) {
                log.count("message from the page")
                answering.execute { answered(bridge, message) }
            }
        }
}
