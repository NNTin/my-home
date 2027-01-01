package xyz.nntin.myhome

import android.app.Application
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
import java.util.concurrent.Callable
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit

object ChannelHost {
    private const val LOG_FILE = "channel-log.txt"
    private val origin: Uri = Uri.parse(BuildConfig.ORIGIN)
    private var connection: CustomTabsServiceConnection? = null

    @Volatile private var session: CustomTabsSession? = null

    private val answering: ExecutorService = Executors.newSingleThreadExecutor()

    @Volatile private var gate = ChannelGate()

    @Volatile private var application: Application? = null

    private val keeping =
        Executors.newSingleThreadScheduledExecutor { task -> Thread(task, "channel-log").apply { isDaemon = true } }

    private val keeper: LogKeeper =
        LogKeeper({ log.lines().joinToString("\n") }, ::write) { delayMs, task ->
            keeping.schedule(Runnable(task), delayMs, TimeUnit.MILLISECONDS)
        }

    val log: ChannelLog = ChannelLog(changed = keeper::changed)

    private val browsing: ExecutorService =
        Executors.newSingleThreadExecutor { task -> Thread(task, "browser").apply { isDaemon = true } }

    private val link = BrowserLink(browsing, ::note)

    fun start(app: Application) {
        application = app
    }

    fun note(step: String) = log.add(SystemClock.elapsedRealtime(), step)

    fun flush() = keeper.flush()

    fun earlier(then: (List<String>) -> Unit) = keeping.execute { then(read()) }

    private fun read(): List<String> {
        val app = application ?: return emptyList()
        return try {
            File(app.filesDir, LOG_FILE).readLines()
        } catch (_: IOException) {
            emptyList()
        }
    }

    private fun write(text: String) {
        val app = application ?: return
        try {
            File(app.filesDir, LOG_FILE).writeText(text)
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
        val held = session
        if (held != null) {
            note("session: the one of this process is used again")
            if (gate.needsValidation) link.call { validate(held) }
            onSession(held)
            return
        }
        val bridge = FutureTask(Callable { built(app, provider) })
        val made =
            object : CustomTabsServiceConnection() {
                override fun onCustomTabsServiceConnected(
                    name: ComponentName,
                    client: CustomTabsClient,
                ) {
                    note("service: connected to ${name.packageName}")
                    link.connected({ client.warmup(0L) }, { client.newSession(callback(bridge)) }) { created ->
                        remember(created)
                        if (created != null) validate(created)
                        onSession(created)
                    }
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
        answering.execute(bridge)
    }

    private fun built(
        app: Context,
        provider: String,
    ): Bridge {
        val services = Services.of(app)
        val accepted = services.acceptedKeys.keys.sorted()
        note("context keys accepted: ${if (accepted.isEmpty()) "none" else accepted.joinToString(", ")}")
        val host = AppHost(app, provider, services.ledger, log::lines)
        return Bridge(host, services.session, services.transfers, services.drafts, services.surfaces, services.vision)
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

    private fun requestChannel() =
        link.call {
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

    private fun callback(bridge: Future<Bridge>) =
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
                link.call {
                    post("hello", Bridge.HELLO)
                    log.count("hello to the page")
                }
            }

            override fun onPostMessage(
                message: String,
                extras: Bundle?,
            ) {
                log.count("message from the page")
                answering.execute { answered(bridge.get(), message) }
            }
        }
}
