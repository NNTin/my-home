package xyz.nntin.myhome.camera

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.media.ExifInterface
import android.os.Bundle
import android.os.SystemClock
import android.util.Size
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import org.json.JSONObject
import xyz.nntin.myhome.bridge.AppHost
import xyz.nntin.myhome.bridge.Bridge
import xyz.nntin.myhome.bridge.Ledger
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

class CameraActivity : ComponentActivity() {
    private lateinit var ledger: Ledger
    private lateinit var preview: PreviewView
    private lateinit var status: TextView
    private lateinit var shutter: Button
    private val worker: ExecutorService = Executors.newSingleThreadExecutor()
    private val meter = VisionMeter()
    private var operationId: String? = null
    private var imageCapture: ImageCapture? = null
    private var thermalBefore = "unknown"
    private var settled = false

    private val permission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) startCamera() else failWith("permission-denied")
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ledger = Ledger(applicationContext)
        operationId =
            savedInstanceState?.getString(OPERATION)
                ?: ledger.consume(intent?.data?.getQueryParameter("nonce"), SystemClock.elapsedRealtime())
        if (operationId == null) {
            finish()
            return
        }
        thermalBefore = AppHost.thermalNow(this)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(layout())
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            startCamera()
        } else {
            permission.launch(Manifest.permission.CAMERA)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(OPERATION, operationId)
    }

    override fun onDestroy() {
        super.onDestroy()
        if (isFinishing) {
            val id = operationId
            if (id != null && !settled) ledger.cancel(id)
            meter.close()
            worker.shutdown()
        }
    }

    private fun layout(): FrameLayout {
        val root = FrameLayout(this)
        preview = PreviewView(this)
        status = TextView(this).apply { setPadding(32, 96, 32, 32) }
        shutter =
            Button(this).apply {
                text = "Take photo"
                isEnabled = false
                setOnClickListener { takePhoto() }
            }
        val close =
            Button(this).apply {
                text = "Close"
                setOnClickListener { finish() }
            }
        val bar =
            LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER
                setPadding(32, 32, 32, 96)
                addView(shutter)
                addView(close)
            }
        val match = FrameLayout.LayoutParams.MATCH_PARENT
        val wrap = FrameLayout.LayoutParams.WRAP_CONTENT
        root.addView(preview, FrameLayout.LayoutParams(match, match))
        root.addView(status, FrameLayout.LayoutParams(match, wrap, Gravity.TOP))
        root.addView(bar, FrameLayout.LayoutParams(match, wrap, Gravity.BOTTOM))
        return root
    }

    private fun startCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener(
            {
                val provider = future.get()
                val view = Preview.Builder().build().also { it.setSurfaceProvider(preview.surfaceProvider) }
                val capture = ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY).build()
                val strategy =
                    ResolutionStrategy(Size(640, 480), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)
                val analysis =
                    ImageAnalysis
                        .Builder()
                        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                        .setResolutionSelector(ResolutionSelector.Builder().setResolutionStrategy(strategy).build())
                        .build()
                analysis.setAnalyzer(worker, meter)
                try {
                    provider.unbindAll()
                    provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, view, capture, analysis)
                    imageCapture = capture
                    shutter.isEnabled = true
                } catch (_: IllegalArgumentException) {
                    failWith("camera-unavailable")
                } catch (_: IllegalStateException) {
                    failWith("camera-unavailable")
                }
            },
            ContextCompat.getMainExecutor(this),
        )
    }

    private fun takePhoto() {
        val capture = imageCapture ?: return
        val id = operationId ?: return
        shutter.isEnabled = false
        status.text = "Saving"
        val directory = File(filesDir, "captures").apply { mkdirs() }
        val file = File(directory, "$id.jpg")
        val startedMs = SystemClock.elapsedRealtime()
        capture.takePicture(
            ImageCapture.OutputFileOptions.Builder(file).build(),
            ContextCompat.getMainExecutor(this),
            object : ImageCapture.OnImageSavedCallback {
                override fun onImageSaved(outputFileResults: ImageCapture.OutputFileResults) {
                    val captureMs = SystemClock.elapsedRealtime() - startedMs
                    meter.pause()
                    worker.execute { persist(id, file, captureMs) }
                }

                override fun onError(exception: ImageCaptureException) {
                    failWith("camera-unavailable")
                }
            },
        )
    }

    private fun persist(
        id: String,
        file: File,
        captureMs: Long,
    ) {
        val startedMs = SystemClock.elapsedRealtime()
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
            runOnUiThread { failWith("integrity-failed") }
            return
        }
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        val image =
            JSONObject()
                .put("widthPx", bounds.outWidth)
                .put("heightPx", bounds.outHeight)
                .put("bytes", file.length())
                .put("sha256", Bridge.hex(digest.digest()))
                .put("rotationDegrees", rotationOf(file))
                .put("captureMs", captureMs)
        val still = StillVision.measure(applicationContext, file)
        image.put("persistMs", SystemClock.elapsedRealtime() - startedMs)
        val thermal = JSONObject().put("before", thermalBefore).put("after", AppHost.thermalNow(this))
        ledger.complete(id, image, meter.measured(still), thermal)
        settled = true
        runOnUiThread { finish() }
    }

    private fun rotationOf(file: File): Int {
        val exif = ExifInterface(file.path)
        return when (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90
            ExifInterface.ORIENTATION_ROTATE_180 -> 180
            ExifInterface.ORIENTATION_ROTATE_270 -> 270
            else -> 0
        }
    }

    private fun failWith(code: String) {
        val id = operationId
        if (id != null) ledger.fail(id, code)
        settled = true
        finish()
    }

    companion object {
        private const val OPERATION = "operation"
    }
}
