package xyz.nntin.myhome.camera

import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.objects.ObjectDetection
import com.google.mlkit.vision.objects.ObjectDetector
import com.google.mlkit.vision.objects.defaults.ObjectDetectorOptions
import org.json.JSONObject

class VisionMeter : ImageAnalysis.Analyzer {
    private val detector: ObjectDetector =
        ObjectDetection.getClient(
            ObjectDetectorOptions
                .Builder()
                .setDetectorMode(ObjectDetectorOptions.STREAM_MODE)
                .enableMultipleObjects()
                .enableClassification()
                .build(),
        )
    private val timings = Timings()

    @Volatile private var paused = false

    @Volatile private var lastStartMs = 0L

    @Volatile private var dropped = 0

    @Volatile private var objectsMax = 0

    @Volatile private var tracked = false

    @Volatile private var width = 0

    @Volatile private var height = 0

    fun pause() {
        paused = true
    }

    fun close() {
        paused = true
        detector.close()
    }

    @OptIn(ExperimentalGetImage::class)
    override fun analyze(proxy: ImageProxy) {
        val image = proxy.image
        val startedMs = SystemClock.elapsedRealtime()
        if (image == null || paused) {
            proxy.close()
            return
        }
        if (startedMs - lastStartMs < MIN_INTERVAL_MS) {
            dropped++
            proxy.close()
            return
        }
        lastStartMs = startedMs
        width = proxy.width
        height = proxy.height
        val startedNs = SystemClock.elapsedRealtimeNanos()
        detector
            .process(InputImage.fromMediaImage(image, proxy.imageInfo.rotationDegrees))
            .addOnSuccessListener { objects ->
                timings.add((SystemClock.elapsedRealtimeNanos() - startedNs) / 1_000_000.0)
                if (objects.size > objectsMax) objectsMax = objects.size
                if (objects.any { it.trackingId != null }) tracked = true
            }.addOnCompleteListener { proxy.close() }
    }

    fun measured(still: StillVision.Result?): JSONObject? {
        if (width == 0 || height == 0) return null
        return JSONObject()
            .put("analysisWidthPx", width)
            .put("analysisHeightPx", height)
            .put("frames", timings.count)
            .put("dropped", dropped)
            .put("medianMs", timings.percentile(0.5))
            .put("p95Ms", timings.percentile(0.95))
            .put("objectsMax", objectsMax.coerceAtMost(5))
            .put("tracked", tracked)
            .put("stillMs", still?.ms ?: JSONObject.NULL)
            .put("stillLabels", still?.labels ?: JSONObject.NULL)
            .put("stillObjects", still?.objects ?: JSONObject.NULL)
    }

    companion object {
        private const val MIN_INTERVAL_MS = 100L
    }
}
