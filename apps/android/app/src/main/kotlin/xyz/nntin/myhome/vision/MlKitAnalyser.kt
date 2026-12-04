package xyz.nntin.myhome.vision

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.SystemClock
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.label.ImageLabeling
import com.google.mlkit.vision.label.defaults.ImageLabelerOptions
import com.google.mlkit.vision.objects.ObjectDetection
import com.google.mlkit.vision.objects.defaults.ObjectDetectorOptions
import xyz.nntin.myhome.BuildConfig
import java.io.File
import java.util.concurrent.ExecutionException
import kotlin.math.max
import kotlin.math.roundToInt

class MlKitAnalyser : Analyser {
    override val library = "mlkit"
    override val labeler: String = BuildConfig.MLKIT_LABELER
    override val detector: String = BuildConfig.MLKIT_DETECTOR

    override fun analyze(image: File): Analysis? {
        val bitmap = decoded(image) ?: return null
        val labels = ImageLabeling.getClient(ImageLabelerOptions.DEFAULT_OPTIONS)
        val objects =
            ObjectDetection.getClient(
                ObjectDetectorOptions
                    .Builder()
                    .setDetectorMode(ObjectDetectorOptions.SINGLE_IMAGE_MODE)
                    .enableMultipleObjects()
                    .enableClassification()
                    .build(),
            )
        return try {
            val input = InputImage.fromBitmap(bitmap, 0)
            val startedNs = SystemClock.elapsedRealtimeNanos()
            val labelled = Tasks.await(labels.process(input))
            val found = Tasks.await(objects.process(input))
            val elapsedMs = (SystemClock.elapsedRealtimeNanos() - startedNs) / 1_000_000.0
            Analysis(
                bitmap.width,
                bitmap.height,
                labelled.map { AnalysedLabel(it.index, it.text, it.confidence) },
                found.map { item ->
                    val box = item.boundingBox
                    AnalysedObject(
                        intArrayOf(box.left, box.top, box.right, box.bottom),
                        item.labels.map { AnalysedLabel(it.index, it.text, it.confidence) },
                    )
                },
                elapsedMs,
            )
        } catch (_: ExecutionException) {
            null
        } catch (_: InterruptedException) {
            null
        } finally {
            labels.close()
            objects.close()
            bitmap.recycle()
        }
    }

    private fun decoded(file: File): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, bounds)
        val longest = max(bounds.outWidth, bounds.outHeight)
        if (longest <= 0) return null
        var sample = 1
        while (longest / (sample * 2) >= MAX_EDGE_PX) sample *= 2
        val options = BitmapFactory.Options().apply { inSampleSize = sample }
        val bitmap = BitmapFactory.decodeFile(file.path, options) ?: return null
        val edge = max(bitmap.width, bitmap.height)
        if (edge <= MAX_EDGE_PX) return bitmap
        val scale = MAX_EDGE_PX.toDouble() / edge
        val width = (bitmap.width * scale).roundToInt().coerceAtLeast(1)
        val height = (bitmap.height * scale).roundToInt().coerceAtLeast(1)
        val scaled = Bitmap.createScaledBitmap(bitmap, width, height, true)
        if (scaled !== bitmap) bitmap.recycle()
        return scaled
    }

    companion object {
        const val MAX_EDGE_PX = 1600
    }
}
