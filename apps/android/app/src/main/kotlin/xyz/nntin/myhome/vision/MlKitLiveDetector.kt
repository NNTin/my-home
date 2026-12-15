package xyz.nntin.myhome.vision

import android.graphics.BitmapFactory
import android.os.SystemClock
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.common.MlKitException
import com.google.mlkit.common.model.LocalModel
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.objects.ObjectDetection
import com.google.mlkit.vision.objects.ObjectDetector
import com.google.mlkit.vision.objects.custom.CustomObjectDetectorOptions
import xyz.nntin.myhome.camera.Names
import xyz.nntin.myhome.camera.VisionMeter
import java.util.concurrent.ExecutionException

class MlKitLiveDetector : LiveDetector {
    private var client: ObjectDetector? = null

    @Synchronized
    override fun detect(jpeg: ByteArray): DetectedFrame? {
        val startedNs = SystemClock.elapsedRealtimeNanos()
        val bitmap = BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size) ?: return null
        val decodedNs = SystemClock.elapsedRealtimeNanos()
        return try {
            val detector = client ?: created().also { client = it }
            val found = Tasks.await(detector.process(InputImage.fromBitmap(bitmap, 0)))
            val doneNs = SystemClock.elapsedRealtimeNanos()
            DetectedFrame(
                bitmap.width,
                bitmap.height,
                found.map { item ->
                    val box = item.boundingBox
                    DetectedObject(
                        item.trackingId,
                        intArrayOf(box.left, box.top, box.right, box.bottom),
                        item.labels.map { AnalysedLabel(it.index, it.text, it.confidence) },
                    )
                },
                (decodedNs - startedNs) / NS_PER_MS,
                (doneNs - decodedNs) / NS_PER_MS,
            )
        } catch (_: ExecutionException) {
            null
        } catch (_: InterruptedException) {
            null
        } catch (_: MlKitException) {
            null
        } finally {
            bitmap.recycle()
        }
    }

    @Synchronized
    override fun release(): Boolean {
        val held = client ?: return false
        held.close()
        client = null
        return true
    }

    private fun created(): ObjectDetector {
        val model = LocalModel.Builder().setAssetFilePath(VisionMeter.CLASSIFIER_ASSET).build()
        val options =
            CustomObjectDetectorOptions
                .Builder(model)
                .setDetectorMode(CustomObjectDetectorOptions.STREAM_MODE)
                .enableMultipleObjects()
                .enableClassification()
                .setClassificationConfidenceThreshold(Names.SPECIFIC)
                .setMaxPerObjectLabelCount(VisionAnalyses.MAX_OBJECT_LABELS)
                .build()
        return ObjectDetection.getClient(options)
    }

    companion object {
        private const val NS_PER_MS = 1_000_000.0
    }
}
