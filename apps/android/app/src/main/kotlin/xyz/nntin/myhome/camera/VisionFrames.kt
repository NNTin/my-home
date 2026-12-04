package xyz.nntin.myhome.camera

import org.json.JSONArray
import org.json.JSONObject

class SeenLabel(
    val index: Int,
    val text: String,
    val confidence: Float,
)

class Seen(
    val trackingId: Int?,
    val box: IntArray,
    val labels: List<SeenLabel>,
    val words: List<SeenLabel>? = null,
)

class SeenFrame(
    val objects: List<Seen>,
    val imageWidth: Int,
    val imageHeight: Int,
    val analysedAtMs: Long,
    val names: String = Names.COARSE,
)

class VisionFrames(
    private val operationId: String,
) {
    private var sequence = 0

    fun event(
        frame: SeenFrame,
        viewWidth: Int,
        viewHeight: Int,
        nowMs: Long,
    ): JSONObject? {
        val ageMs = nowMs - frame.analysedAtMs
        if (ageMs < 0 || ageMs > MAX_AGE_MS) return null
        val objects = JSONArray()
        for (seen in frame.objects) {
            if (objects.length() == MAX_OBJECTS) break
            val box = PreviewMapping.fractions(seen.box, frame.imageWidth, frame.imageHeight, viewWidth, viewHeight)
            if (box != null) objects.put(objectOf(seen, box))
        }
        sequence++
        return JSONObject()
            .put("operationId", operationId)
            .put("sequence", sequence)
            .put("ageMs", ageMs)
            .put("names", frame.names)
            .put("objects", objects)
    }

    private fun objectOf(
        seen: Seen,
        box: DoubleArray,
    ): JSONObject {
        val item =
            JSONObject()
                .put("trackingId", seen.trackingId ?: JSONObject.NULL)
                .put("box", JSONArray(box.toList()))
                .put("labels", labelsOf(seen.labels))
        val words = seen.words
        if (words != null) item.put("words", labelsOf(words))
        return item
    }

    private fun labelsOf(found: List<SeenLabel>): JSONArray {
        val labels = JSONArray()
        for (label in found) {
            if (labels.length() == MAX_LABELS) break
            val confidence = label.confidence.toDouble()
            if (!confidence.isFinite() || label.index < 0 || label.text.isEmpty()) continue
            val rounded = Math.round(confidence.coerceIn(0.0, 1.0) * 1000) / 1000.0
            labels.put(
                JSONObject()
                    .put("index", label.index)
                    .put("text", label.text.take(MAX_LABEL_CHARS))
                    .put("confidence", rounded),
            )
        }
        return labels
    }

    companion object {
        const val MAX_AGE_MS = 500L
        const val MAX_OBJECTS = 5
        const val MAX_LABELS = 3
        const val MAX_LABEL_CHARS = 64
    }
}

object StreamPolicy {
    const val INTERVAL_MS = 100L

    fun intervalMs(thermal: String): Long? =
        when (thermal) {
            "moderate" -> INTERVAL_MS * 2
            "severe", "critical", "emergency", "shutdown" -> null
            else -> INTERVAL_MS
        }
}
