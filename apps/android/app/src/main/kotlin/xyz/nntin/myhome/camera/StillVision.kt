package xyz.nntin.myhome.camera

import android.content.Context
import android.net.Uri
import android.os.SystemClock
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.label.ImageLabeling
import com.google.mlkit.vision.label.defaults.ImageLabelerOptions
import com.google.mlkit.vision.objects.ObjectDetection
import com.google.mlkit.vision.objects.defaults.ObjectDetectorOptions
import java.io.File
import java.io.IOException
import java.util.concurrent.ExecutionException

object StillVision {
    class Result(
        val ms: Double,
        val labels: Int,
        val objects: Int,
    )

    fun measure(
        context: Context,
        file: File,
    ): Result? {
        val labeler = ImageLabeling.getClient(ImageLabelerOptions.DEFAULT_OPTIONS)
        val detector =
            ObjectDetection.getClient(
                ObjectDetectorOptions
                    .Builder()
                    .setDetectorMode(ObjectDetectorOptions.SINGLE_IMAGE_MODE)
                    .enableMultipleObjects()
                    .enableClassification()
                    .build(),
            )
        return try {
            val image = InputImage.fromFilePath(context, Uri.fromFile(file))
            val startedNs = SystemClock.elapsedRealtimeNanos()
            val labels = Tasks.await(labeler.process(image))
            val objects = Tasks.await(detector.process(image))
            val ms = (SystemClock.elapsedRealtimeNanos() - startedNs) / 1_000_000.0
            Result(ms, labels.size, objects.size.coerceAtMost(5))
        } catch (_: IOException) {
            null
        } catch (_: ExecutionException) {
            null
        } catch (_: InterruptedException) {
            null
        } finally {
            labeler.close()
            detector.close()
        }
    }
}
