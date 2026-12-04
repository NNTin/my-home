package xyz.nntin.myhome.camera

import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.objects.DetectedObject
import com.google.mlkit.vision.objects.ObjectDetection
import com.google.mlkit.vision.objects.ObjectDetector
import com.google.mlkit.vision.objects.defaults.ObjectDetectorOptions
import org.json.JSONObject

class VisionMeter(
    private val seen: (SeenFrame) -> Unit,
) : ImageAnalysis.Analyzer {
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

    @Volatile private var closed = false

    @Volatile private var intervalMs = StreamPolicy.INTERVAL_MS

    @Volatile private var lastStartMs = 0L

    @Volatile private var dropped = 0

    @Volatile private var objectsMax = 0

    @Volatile private var tracked = false

    @Volatile private var width = 0

    @Volatile private var height = 0

    fun pause() {
        paused = true
    }

    fun resume() {
        paused = false
    }

    fun limit(interval: Long) {
        intervalMs = interval
    }

    fun close() {
        paused = true
        closed = true
        detector.close()
    }

    @OptIn(ExperimentalGetImage::class)
    override fun analyze(proxy: ImageProxy) {
        val image = proxy.image
        val startedMs = SystemClock.elapsedRealtime()
        if (image == null || paused || closed) {
            proxy.close()
            return
        }
        if (startedMs - lastStartMs < intervalMs) {
            dropped++
            proxy.close()
            return
        }
        lastStartMs = startedMs
        val rotation = proxy.imageInfo.rotationDegrees
        val (uprightWidth, uprightHeight) = PreviewMapping.upright(proxy.width, proxy.height, rotation)
        width = proxy.width
        height = proxy.height
        val startedNs = SystemClock.elapsedRealtimeNanos()
        detector
            .process(InputImage.fromMediaImage(image, rotation))
            .addOnSuccessListener { objects ->
                timings.add((SystemClock.elapsedRealtimeNanos() - startedNs) / 1_000_000.0)
                if (objects.size > objectsMax) objectsMax = objects.size
                if (objects.any { it.trackingId != null }) tracked = true
                if (!paused && !closed) seen(SeenFrame(objects.map(::seenOf), uprightWidth, uprightHeight, startedMs))
            }.addOnCompleteListener { proxy.close() }
    }

    private fun seenOf(found: DetectedObject): Seen {
        val box = found.boundingBox
        val labels = found.labels.map { SeenLabel(it.index, it.text, it.confidence) }
        return Seen(found.trackingId, intArrayOf(box.left, box.top, box.right, box.bottom), labels)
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
}
