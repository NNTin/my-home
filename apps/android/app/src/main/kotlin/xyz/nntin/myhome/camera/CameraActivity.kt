package xyz.nntin.myhome.camera

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Size
import android.view.OrientationEventListener
import android.view.Surface
import android.view.WindowManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.Preview
import androidx.camera.core.SessionConfig
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebMessagePortCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import xyz.nntin.myhome.Services
import xyz.nntin.myhome.bridge.AppHost
import xyz.nntin.myhome.bridge.Bridge
import xyz.nntin.myhome.bridge.BridgeFailure
import xyz.nntin.myhome.bridge.Rules
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

class CameraActivity :
    ComponentActivity(),
    CameraControls,
    CameraStart.Steps {
    private lateinit var services: Services
    private lateinit var root: FrameLayout
    private lateinit var preview: PreviewView
    private lateinit var surface: WebView
    private lateinit var loader: WebViewAssetLoader
    private lateinit var start: CameraStart
    private val worker: ExecutorService = Executors.newSingleThreadExecutor()
    private val meter = VisionMeter(worker) { frame -> runOnUiThread { shown(frame) } }
    private lateinit var prefs: DevicePreferences
    private var provider: ProcessCameraProvider? = null
    private var analysis: ImageAnalysis? = null
    private var frames: VisionFrames? = null
    private var protocol: SurfaceProtocol? = null
    private var stream = false
    private var streaming = false
    private var saver = false
    private var listening = false
    private var tables = false
    private val heat = PowerManager.OnThermalStatusChangedListener { status -> heated(Rules.thermalName(status)) }

    @Volatile private var operationId: String? = null

    @Volatile private var principal: String? = null
    private var camera: Camera? = null
    private val started = Awaited<Camera>()
    private var imageCapture: ImageCapture? = null
    private var port: WebMessagePortCompat? = null
    private var turning: OrientationEventListener? = null
    private var thermalBefore = "unknown"

    @Volatile private var settled = false

    private val permission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            start.permission(granted)
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val power = getSystemService(PowerManager::class.java)
        saver = power?.isPowerSaveMode == true
        if (power != null) {
            power.addThermalStatusListener(mainExecutor, heat)
            listening = true
        }
        thermalBefore = AppHost.thermalNow(this)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(layout())
        val granted = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        start = CameraStart(granted, this)
        start.begin()
        val restored = savedInstanceState?.getString(OPERATION)?.let { it to savedInstanceState?.getString(PRINCIPAL) }
        val nonce = intent?.data?.getQueryParameter("nonce")
        val openedMs = SystemClock.elapsedRealtime()
        worker.execute { prepare(restored, nonce, openedMs) }
    }

    private fun prepare(
        restored: Pair<String, String?>?,
        nonce: String?,
        openedMs: Long,
    ) {
        val built = Services.of(this)
        val operation = restored ?: built.ledger.consume(nonce, openedMs)
        operationId = operation?.first
        principal = operation?.second
        if (operation == null) {
            runOnUiThread { if (!isDestroyed) start.prepared(false) }
            return
        }
        val stored = DevicePreferences(this)
        val installed = built.surfaces.current()
        val assets = WebViewAssetLoader.Builder().setDomain(DOMAIN)
        assets.addPathHandler("/factory/", WebViewAssetLoader.AssetsPathHandler(this))
        if (installed != null) {
            assets.addPathHandler("/surface/", WebViewAssetLoader.InternalStoragePathHandler(this, installed))
        }
        val made = assets.build()
        runOnUiThread {
            if (isDestroyed) return@runOnUiThread
            services = built
            prefs = stored
            loader = made
            tables = installed != null
            frames = VisionFrames(operation.first)
            meter.use(namesInUse())
            start.prepared(true)
        }
    }

    override fun warmCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener(
            {
                if (!isDestroyed) {
                    provider = future.get()
                    start.provider()
                }
            },
            ContextCompat.getMainExecutor(this),
        )
    }

    override fun askPermission() = permission.launch(Manifest.permission.CAMERA)

    override fun showSurface() {
        Looper.myQueue().addIdleHandler {
            if (!isFinishing && !isDestroyed) addSurface()
            false
        }
    }

    override fun closeUnopened() = finish()

    override fun refusePermission() = failWith("permission-denied")

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(OPERATION, operationId)
        outState.putString(PRINCIPAL, principal)
    }

    override fun onDestroy() {
        super.onDestroy()
        turning?.disable()
        if (listening) getSystemService(PowerManager::class.java)?.removeThermalStatusListener(heat)
        listening = false
        if (isFinishing) {
            worker.execute {
                val id = operationId
                if (id != null && !settled) Services.of(this).ledger.cancel(id)
            }
            meter.close()
            worker.shutdown()
        }
    }

    override fun capabilities(done: (JSONObject?, BridgeFailure?) -> Unit) {
        started.whenKnown { bound, failure ->
            done(bound?.let(::capabilitiesOf), failure)
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        val rotation = preview.display?.rotation ?: return
        analysis?.targetRotation = rotation
    }

    override fun streamStart(done: (BridgeFailure?) -> Unit) {
        val use = analysis
        val owner = provider
        if (!stream || use == null || owner == null) {
            done(BridgeFailure("unsupported", "this camera has no stream"))
            return
        }
        val interval = StreamPolicy.intervalMs(AppHost.thermalNow(this))
        if (interval == null) {
            done(BridgeFailure("busy", "the phone is too warm for the stream"))
            return
        }
        if (!streaming) {
            preview.display?.let { use.targetRotation = it.rotation }
            try {
                owner.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, use)
            } catch (_: IllegalArgumentException) {
                done(BridgeFailure("unsupported", "the camera refused the stream"))
                return
            } catch (_: IllegalStateException) {
                done(BridgeFailure("camera-unavailable", "the camera is closing"))
                return
            }
            streaming = true
        }
        meter.limit(interval)
        meter.resume()
        prefs.objects = true
        done(null)
        announce("running", null)
    }

    override fun names(mode: String) {
        prefs.names = mode
        meter.use(namesInUse())
    }

    override fun streamStop() {
        halt()
        prefs.objects = false
        announce("off", null)
    }

    private fun capabilitiesOf(bound: Camera): JSONObject {
        val has = JSONObject().put("zoom", true).put("torch", bound.cameraInfo.hasFlashUnit())
        if (stream) has.put("stream", true).put("objects", prefs.objects && !saver)
        if (stream) has.put("names", namesInUse()).put("show", JSONArray(prefs.show))
        return has
    }

    private fun halt() {
        val use = analysis
        if (streaming && use != null) provider?.unbind(use)
        streaming = false
    }

    private fun heated(thermal: String) {
        if (!streaming) return
        val interval = StreamPolicy.intervalMs(thermal)
        if (interval != null) {
            meter.limit(interval)
            return
        }
        halt()
        announce("off", "thermal")
    }

    private fun shown(frame: SeenFrame) {
        if (!streaming) return
        val event = frames?.event(frame, preview.width, preview.height, SystemClock.elapsedRealtime()) ?: return
        protocol?.event("vision.frame", event)
    }

    private fun announce(
        state: String,
        reason: String?,
    ) {
        val data = JSONObject().put("state", state).put("reason", reason ?: JSONObject.NULL)
        protocol?.event("vision.state", data)
    }

    override fun capture(done: (BridgeFailure?) -> Unit) {
        val capture = imageCapture
        val id = operationId
        if (capture == null || id == null) {
            done(BridgeFailure("camera-unavailable", "the camera has not started"))
            return
        }
        meter.pause()
        if (streaming) announce("paused", null)
        val told: (BridgeFailure?) -> Unit = { failure ->
            if (failure != null && streaming) {
                meter.resume()
                announce("running", null)
            }
            done(failure)
        }
        try {
            worker.execute {
                val target =
                    try {
                        targetOf(id)
                    } catch (failure: BridgeFailure) {
                        runOnUiThread { told(failure) }
                        return@execute
                    }
                runOnUiThread { take(capture, id, target, told) }
            }
        } catch (_: RejectedExecutionException) {
            told(BridgeFailure("camera-unavailable", "the camera is closing"))
        }
    }

    private fun take(
        capture: ImageCapture,
        id: String,
        target: File,
        told: (BridgeFailure?) -> Unit,
    ) {
        val startedMs = SystemClock.elapsedRealtime()
        capture.takePicture(
            ImageCapture.OutputFileOptions.Builder(target).build(),
            ContextCompat.getMainExecutor(this),
            object : ImageCapture.OnImageSavedCallback {
                override fun onImageSaved(outputFileResults: ImageCapture.OutputFileResults) {
                    val captureMs = SystemClock.elapsedRealtime() - startedMs
                    try {
                        worker.execute { persist(id, target, captureMs, told) }
                    } catch (_: RejectedExecutionException) {
                        Thread {
                            services.drafts.failed(id, "cancelled")
                            services.measures.finish(id)
                        }.start()
                    }
                }

                override fun onError(exception: ImageCaptureException) {
                    try {
                        worker.execute { abandoned(id, "camera-unavailable", told) }
                    } catch (_: RejectedExecutionException) {
                        told(BridgeFailure("camera-unavailable", "the camera is closing"))
                    }
                }
            },
        )
    }

    override fun zoom(fraction: Double) {
        camera?.cameraControl?.setLinearZoom(fraction.toFloat())
    }

    override fun torch(on: Boolean) {
        camera?.cameraControl?.enableTorch(on)
    }

    override fun close() {
        finish()
    }

    private fun layout(): FrameLayout {
        root = FrameLayout(this)
        preview = PreviewView(this)
        root.addView(preview, FrameLayout.LayoutParams(MATCH, MATCH))
        return root
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun namesInUse(): String = Names.inUse(prefs.names, tables)

    private fun addSurface() {
        surface = WebView(this)
        root.addView(surface, FrameLayout.LayoutParams(MATCH, MATCH))
        surface.setBackgroundColor(Color.TRANSPARENT)
        surface.settings.javaScriptEnabled = true
        surface.settings.allowFileAccess = false
        surface.settings.allowContentAccess = false
        surface.settings.blockNetworkLoads = true
        surface.webViewClient =
            object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? = loader.shouldInterceptRequest(request.url)

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean = true

                override fun onPageFinished(
                    view: WebView,
                    url: String,
                ) {
                    connect()
                }
            }
        surface.loadUrl(if (tables) "$ORIGIN/surface/index.html" else "$ORIGIN/factory/$FACTORY")
    }

    private fun connect() {
        if (port != null) return
        val channel = WebViewFeature.isFeatureSupported(WebViewFeature.CREATE_WEB_MESSAGE_CHANNEL)
        val posting = WebViewFeature.isFeatureSupported(WebViewFeature.POST_WEB_MESSAGE)
        val answering = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_PORT_POST_MESSAGE)
        val listening = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_PORT_SET_MESSAGE_CALLBACK)
        if (!channel || !posting || !answering || !listening) {
            failWith("unsupported")
            return
        }
        open()
    }

    @SuppressLint("RequiresFeature")
    private fun open() {
        val ports = WebViewCompat.createWebMessageChannel(surface)
        val mine = ports[0]
        val protocol = SurfaceProtocol(this) { text -> runOnUiThread { mine.postMessage(WebMessageCompat(text)) } }
        this.protocol = protocol
        mine.setWebMessageCallback(
            object : WebMessagePortCompat.WebMessageCallbackCompat() {
                override fun onMessage(
                    port: WebMessagePortCompat,
                    message: WebMessageCompat?,
                ) {
                    val text = message?.data ?: return
                    protocol.receive(text)
                }
            },
        )
        WebViewCompat.postWebMessage(surface, WebMessageCompat("", arrayOf(ports[1])), Uri.parse(ORIGIN))
        port = mine
    }

    override fun bindCamera() {
        val provider = provider ?: return
        val view = Preview.Builder().build().also { it.setSurfaceProvider(preview.surfaceProvider) }
        val capture = ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY).build()
        val strategy = ResolutionStrategy(Size(640, 480), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)
        val selector = ResolutionSelector.Builder().setResolutionStrategy(strategy).build()
        val analysis =
            ImageAnalysis
                .Builder()
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .setResolutionSelector(selector)
                .build()
        analysis.setAnalyzer(worker, meter)
        try {
            provider.unbindAll()
            val back = CameraSelector.DEFAULT_BACK_CAMERA
            val bound = provider.bindToLifecycle(this, back, view, capture)
            camera = bound
            imageCapture = capture
            this.analysis = analysis
            stream = bound.cameraInfo.isSessionConfigSupported(SessionConfig(view, capture, analysis))
            follow(capture)
            started.ready(bound)
        } catch (_: IllegalArgumentException) {
            failWith("camera-unavailable")
        } catch (_: IllegalStateException) {
            failWith("camera-unavailable")
        }
    }

    private fun follow(capture: ImageCapture) {
        val listener =
            object : OrientationEventListener(this) {
                override fun onOrientationChanged(orientation: Int) {
                    if (orientation == ORIENTATION_UNKNOWN) return
                    capture.targetRotation = rotationOf(orientation)
                }
            }
        listener.enable()
        turning = listener
    }

    private fun rotationOf(degrees: Int): Int =
        when (degrees) {
            in 45 until 135 -> Surface.ROTATION_270
            in 135 until 225 -> Surface.ROTATION_180
            in 225 until 315 -> Surface.ROTATION_90
            else -> Surface.ROTATION_0
        }

    private fun targetOf(id: String): File {
        val owner = principal
        if (owner != null) return services.drafts.begin(owner, id, JSONObject().put("source", "android-camerax"))
        return services.measures.begin(id)
    }

    private fun persist(
        id: String,
        file: File,
        captureMs: Long,
        done: (BridgeFailure?) -> Unit,
    ) {
        try {
            kept(id, file, captureMs, done)
        } finally {
            services.measures.finish(id)
        }
    }

    private fun kept(
        id: String,
        file: File,
        captureMs: Long,
        done: (BridgeFailure?) -> Unit,
    ) {
        val startedMs = SystemClock.elapsedRealtime()
        val size = JpegNormalizer.upright(file)
        if (size == null) {
            abandoned(id, "integrity-failed", done)
            return
        }
        val digest = digestOf(file)
        val image =
            JSONObject()
                .put("widthPx", size.first)
                .put("heightPx", size.second)
                .put("bytes", file.length())
                .put("sha256", digest)
                .put("rotationDegrees", 0)
                .put("captureMs", captureMs)
        val still = StillVision.measure(applicationContext, file)
        try {
            if (principal != null) {
                services.drafts.persisting(id, file.length(), digest)
                services.drafts.published(id)
            }
        } catch (failure: BridgeFailure) {
            abandoned(id, failure.code, done)
            return
        }
        image.put("persistMs", SystemClock.elapsedRealtime() - startedMs)
        val thermal = JSONObject().put("before", thermalBefore).put("after", AppHost.thermalNow(this))
        services.ledger.complete(id, image, meter.measured(still), thermal)
        settled = true
        runOnUiThread { done(null) }
    }

    private fun abandoned(
        id: String,
        code: String,
        done: (BridgeFailure?) -> Unit,
    ) {
        services.drafts.failed(id, code)
        services.measures.finish(id)
        services.ledger.fail(id, code)
        settled = true
        runOnUiThread { done(BridgeFailure(code, "the photo was not kept")) }
    }

    private fun digestOf(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        return Bridge.hex(digest.digest())
    }

    private fun failWith(code: String) {
        started.failed(BridgeFailure(code, "the camera did not start"))
        val id = operationId
        settled = true
        if (id != null) {
            try {
                worker.execute { services.ledger.fail(id, code) }
            } catch (_: RejectedExecutionException) {
                Thread { services.ledger.fail(id, code) }.start()
            }
        }
        finish()
    }

    companion object {
        private const val OPERATION = "operation"
        private const val PRINCIPAL = "principal"
        private const val DOMAIN = "appassets.androidplatform.net"
        private const val ORIGIN = "https://$DOMAIN"
        private const val FACTORY = "factory-surface/index.html"
        private const val MATCH = FrameLayout.LayoutParams.MATCH_PARENT
    }
}
