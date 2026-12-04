package xyz.nntin.myhome.vision

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import xyz.nntin.myhome.bridge.BridgeFailure
import xyz.nntin.myhome.drafts.Analysable
import xyz.nntin.myhome.drafts.Drafts
import java.io.File
import java.io.IOException

class AnalysedLabel(
    val index: Int,
    val text: String,
    val confidence: Float,
)

class AnalysedObject(
    val box: IntArray,
    val labels: List<AnalysedLabel>,
)

class Analysis(
    val widthPx: Int,
    val heightPx: Int,
    val labels: List<AnalysedLabel>,
    val objects: List<AnalysedObject>,
    val elapsedMs: Double,
)

interface Analyser {
    val library: String
    val labeler: String
    val detector: String

    fun analyze(image: File): Analysis?
}

class VisionAnalyses(
    private val drafts: Drafts,
    private val analyser: Analyser,
) {
    private var running = false

    fun analyze(
        principal: String,
        captureId: String,
    ): JSONObject {
        val target = drafts.analysable(principal, captureId)
        stored(target)?.let { return it }
        synchronized(this) {
            if (running) throw BridgeFailure("busy", "another photo is being analysed")
            running = true
        }
        try {
            val analysis =
                analyser.analyze(target.image) ?: throw BridgeFailure("integrity-failed", "no image to analyse")
            val result = resultOf(captureId, target.sha256, analysis)
            keep(target.analysis, result)
            return result
        } finally {
            synchronized(this) { running = false }
        }
    }

    private fun analyserJson(): JSONObject =
        JSONObject()
            .put("library", analyser.library)
            .put("labeler", analyser.labeler)
            .put("detector", analyser.detector)

    private fun stored(target: Analysable): JSONObject? {
        if (!target.analysis.isFile) return null
        val kept =
            try {
                JSONObject(target.analysis.readText())
            } catch (_: IOException) {
                return null
            } catch (_: JSONException) {
                return null
            }
        if (kept.optString("inputSha256") != target.sha256) return null
        val by = kept.optJSONObject("analyser") ?: return null
        val same =
            by.optString("library") == analyser.library &&
                by.optString("labeler") == analyser.labeler &&
                by.optString("detector") == analyser.detector
        return if (same) kept else null
    }

    private fun keep(
        file: File,
        result: JSONObject,
    ) {
        val partial = File(file.parentFile, "${file.name}.partial")
        try {
            partial.writeText(result.toString())
            if (!partial.renameTo(file)) partial.delete()
        } catch (_: IOException) {
            partial.delete()
        }
    }

    private fun resultOf(
        captureId: String,
        sha256: String,
        analysis: Analysis,
    ): JSONObject {
        val objects = JSONArray()
        for (found in analysis.objects) {
            if (objects.length() == MAX_OBJECTS) break
            val box = boxOf(found.box, analysis.widthPx, analysis.heightPx) ?: continue
            val item = JSONObject().put("trackingId", JSONObject.NULL).put("box", box)
            objects.put(item.put("labels", labelsOf(found.labels, MAX_OBJECT_LABELS)))
        }
        return JSONObject()
            .put("captureId", captureId)
            .put("analyser", analyserJson())
            .put("inputSha256", sha256)
            .put("imageWidthPx", analysis.widthPx)
            .put("imageHeightPx", analysis.heightPx)
            .put("labels", labelsOf(analysis.labels, MAX_LABELS))
            .put("objects", objects)
            .put("elapsedMs", Math.round(analysis.elapsedMs.coerceIn(0.0, MAX_ELAPSED_MS)))
    }

    companion object {
        const val MAX_LABELS = 20
        const val MAX_OBJECTS = 5
        const val MAX_OBJECT_LABELS = 3
        const val MAX_LABEL_CHARS = 64
        private const val MAX_ELAPSED_MS = 3_600_000.0

        fun labelsOf(
            labels: List<AnalysedLabel>,
            most: Int,
        ): JSONArray {
            val kept = JSONArray()
            val ranked = labels.filter { it.confidence.toDouble().isFinite() }.sortedByDescending { it.confidence }
            for (label in ranked) {
                if (kept.length() == most) break
                if (label.index < 0 || label.text.isEmpty()) continue
                val confidence = Math.round(label.confidence.toDouble().coerceIn(0.0, 1.0) * 1000) / 1000.0
                val item = JSONObject().put("index", label.index).put("text", label.text.take(MAX_LABEL_CHARS))
                kept.put(item.put("confidence", confidence))
            }
            return kept
        }

        fun boxOf(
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
            return JSONArray(listOf(left, top, right, bottom))
        }
    }
}
