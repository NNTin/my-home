package xyz.nntin.myhome.vision

import org.json.JSONArray
import org.json.JSONObject
import xyz.nntin.myhome.bridge.BridgeFailure
import java.util.Base64

class DetectedObject(
    val trackingId: Int?,
    val box: IntArray,
    val labels: List<AnalysedLabel>,
)

class DetectedFrame(
    val widthPx: Int,
    val heightPx: Int,
    val objects: List<DetectedObject>,
    val decodeMs: Double,
    val detectMs: Double,
)

interface LiveDetector {
    fun detect(jpeg: ByteArray): DetectedFrame?

    fun release(): Boolean
}

class LiveDetections(
    private val detector: LiveDetector,
) {
    private var running = false

    fun detect(jpeg: String): JSONObject {
        if (jpeg.length > MAX_JPEG_CHARS) throw BridgeFailure("invalid-request", "jpeg is longer than $MAX_JPEG_CHARS")
        val bytes =
            try {
                Base64.getDecoder().decode(jpeg)
            } catch (_: IllegalArgumentException) {
                throw BridgeFailure("invalid-request", "jpeg is no base64")
            }
        synchronized(this) {
            if (running) throw BridgeFailure("busy", "another picture is being analysed")
            running = true
        }
        try {
            val frame = detector.detect(bytes) ?: throw BridgeFailure("integrity-failed", "no picture to analyse")
            return resultOf(frame)
        } finally {
            synchronized(this) { running = false }
        }
    }

    fun release(): JSONObject = JSONObject().put("released", detector.release())

    companion object {
        const val MAX_JPEG_CHARS = 128 * 1024
        private const val MAX_MS = 3_600_000.0

        fun resultOf(frame: DetectedFrame): JSONObject {
            val objects = JSONArray()
            for (found in frame.objects) {
                if (objects.length() == VisionAnalyses.MAX_OBJECTS) break
                val box = fractions(found.box, frame.widthPx, frame.heightPx) ?: continue
                val item = JSONObject().put("trackingId", found.trackingId ?: JSONObject.NULL).put("box", box)
                objects.put(item.put("labels", VisionAnalyses.labelsOf(found.labels, VisionAnalyses.MAX_OBJECT_LABELS)))
            }
            return JSONObject()
                .put("imageWidthPx", frame.widthPx)
                .put("imageHeightPx", frame.heightPx)
                .put("objects", objects)
                .put("decodeMs", tenths(frame.decodeMs))
                .put("detectMs", tenths(frame.detectMs))
        }

        fun fractions(
            box: IntArray,
            width: Int,
            height: Int,
        ): JSONArray? {
            if (box.size != 4 || width <= 0 || height <= 0) return null
            val left = box[0].coerceIn(0, width)
            val top = box[1].coerceIn(0, height)
            val right = box[2].coerceIn(0, width)
            val bottom = box[3].coerceIn(0, height)
            if (right <= left || bottom <= top) return null
            return JSONArray(
                listOf(
                    share(left, width),
                    share(top, height),
                    share(right, width),
                    share(bottom, height),
                ),
            )
        }

        private fun share(
            part: Int,
            whole: Int,
        ): Double = Math.round(part.toDouble() / whole * 10_000) / 10_000.0

        private fun tenths(ms: Double): Double = Math.round(ms.coerceIn(0.0, MAX_MS) * 10) / 10.0
    }
}
