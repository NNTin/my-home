package xyz.nntin.myhome.camera

import android.graphics.Bitmap
import android.graphics.Matrix
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import com.google.mlkit.common.model.LocalModel
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.label.ImageLabeler
import com.google.mlkit.vision.label.ImageLabeling
import com.google.mlkit.vision.label.defaults.ImageLabelerOptions
import com.google.mlkit.vision.objects.DetectedObject
import com.google.mlkit.vision.objects.ObjectDetection
import com.google.mlkit.vision.objects.ObjectDetector
import com.google.mlkit.vision.objects.custom.CustomObjectDetectorOptions
import com.google.mlkit.vision.objects.defaults.ObjectDetectorOptions
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executor
import java.util.concurrent.RejectedExecutionException

class VisionMeter(
    private val worker: Executor,
    private val seen: (SeenFrame) -> Unit,
) : ImageAnalysis.Analyzer {
    private var coarse: ObjectDetector? = null
    private var classifier: ObjectDetector? = null
    private var labeler: ImageLabeler? = null
    private val after =
        Executor { task ->
            try {
                worker.execute(task)
            } catch (_: RejectedExecutionException) {
                task.run()
            }
        }
    private val timings = Timings()
    private val naming = Timings()
    private val counts = NameCounts()
    private val schedule = WordsSchedule()
    private val words = ConcurrentHashMap<Int, List<SeenLabel>>()

    @Volatile private var names = Names.COARSE

    @Volatile private var labelling = false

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

    fun use(mode: String) {
        if (mode !in Names.ALL || mode == names) return
        after.execute {
            names = mode
            schedule.clear()
            words.clear()
            counts.clear()
            naming.clear()
            timings.clear()
        }
    }

    fun close() {
        paused = true
        closed = true
        after.execute {
            coarse?.close()
            classifier?.close()
            labeler?.close()
        }
    }

    private fun detector(mode: String): ObjectDetector {
        if (mode != Names.CLASSIFIER) return coarse ?: coarseClient().also { coarse = it }
        return classifier ?: classifierClient().also { classifier = it }
    }

    private fun coarseClient(): ObjectDetector =
        ObjectDetection.getClient(
            ObjectDetectorOptions
                .Builder()
                .setDetectorMode(ObjectDetectorOptions.STREAM_MODE)
                .enableMultipleObjects()
                .enableClassification()
                .build(),
        )

    private fun classifierClient(): ObjectDetector {
        val model = LocalModel.Builder().setAssetFilePath(CLASSIFIER_ASSET).build()
        val options =
            CustomObjectDetectorOptions
                .Builder(model)
                .setDetectorMode(CustomObjectDetectorOptions.STREAM_MODE)
                .enableMultipleObjects()
                .enableClassification()
                .setClassificationConfidenceThreshold(Names.SPECIFIC)
                .setMaxPerObjectLabelCount(MAX_NAMES)
                .build()
        return ObjectDetection.getClient(options)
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
        val mode = names
        val rotation = proxy.imageInfo.rotationDegrees
        val (uprightWidth, uprightHeight) = PreviewMapping.upright(proxy.width, proxy.height, rotation)
        width = proxy.width
        height = proxy.height
        val startedNs = SystemClock.elapsedRealtimeNanos()
        detector(mode)
            .process(InputImage.fromMediaImage(image, rotation))
            .addOnSuccessListener(after) { objects ->
                timings.add((SystemClock.elapsedRealtimeNanos() - startedNs) / 1_000_000.0)
                if (objects.size > objectsMax) objectsMax = objects.size
                if (objects.any { it.trackingId != null }) tracked = true
                if (mode == Names.WORDS) nameOne(proxy, objects, rotation)
                val found = objects.map { seenOf(it, mode) }
                counts.add(found.size, found.count { specific(it, mode) })
                if (!paused && !closed) seen(SeenFrame(found, uprightWidth, uprightHeight, startedMs, mode))
            }.addOnCompleteListener(after) { proxy.close() }
    }

    private fun specific(
        found: Seen,
        mode: String,
    ): Boolean {
        val named =
            when (mode) {
                Names.WORDS -> found.words
                Names.CLASSIFIER -> found.labels
                else -> null
            }
        return named.orEmpty().any { it.confidence >= Names.SPECIFIC }
    }

    private fun nameOne(
        proxy: ImageProxy,
        objects: List<DetectedObject>,
        rotation: Int,
    ) {
        if (labelling || closed) return
        val nowMs = SystemClock.elapsedRealtime()
        val ids = objects.mapNotNull { it.trackingId }
        val id = schedule.due(ids, nowMs) ?: return
        val target = objects.first { it.trackingId == id }.boundingBox
        val upright = uprightOf(proxy.toBitmap(), rotation)
        val box = intArrayOf(target.left, target.top, target.right, target.bottom)
        val crop = CropBox.of(box, upright.width, upright.height)
        if (crop == null) {
            upright.recycle()
            return
        }
        val piece = Bitmap.createBitmap(upright, crop[0], crop[1], crop[2] - crop[0], crop[3] - crop[1])
        if (piece !== upright) upright.recycle()
        schedule.asked(id, nowMs)
        labelling = true
        val startedNs = SystemClock.elapsedRealtimeNanos()
        val client = labeler ?: ImageLabeling.getClient(ImageLabelerOptions.DEFAULT_OPTIONS).also { labeler = it }
        client
            .process(InputImage.fromBitmap(piece, 0))
            .addOnSuccessListener(after) { labels ->
                naming.add((SystemClock.elapsedRealtimeNanos() - startedNs) / 1_000_000.0)
                words[id] = labels.take(MAX_NAMES).map { SeenLabel(it.index, it.text, it.confidence) }
            }.addOnCompleteListener(after) {
                labelling = false
                piece.recycle()
            }
    }

    private fun uprightOf(
        bitmap: Bitmap,
        rotation: Int,
    ): Bitmap {
        if (rotation % 360 == 0) return bitmap
        val turn = Matrix().apply { postRotate(rotation.toFloat()) }
        val turned = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, turn, true)
        if (turned !== bitmap) bitmap.recycle()
        return turned
    }

    private fun seenOf(
        found: DetectedObject,
        mode: String,
    ): Seen {
        val box = found.boundingBox
        val labels = found.labels.map { SeenLabel(it.index, it.text, it.confidence) }
        val named = if (mode == Names.WORDS) found.trackingId?.let { words[it] } else null
        return Seen(found.trackingId, intArrayOf(box.left, box.top, box.right, box.bottom), labels, named)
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
            .put("names", names)
            .put("specificShare", counts.share() ?: JSONObject.NULL)
            .put("namingMedianMs", if (naming.count == 0) JSONObject.NULL else naming.percentile(0.5))
    }

    companion object {
        const val CLASSIFIER_ASSET = "classifier/object_labeler.tflite"
        private const val MAX_NAMES = 3
    }
}
