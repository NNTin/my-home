package xyz.nntin.myhome.camera

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

object Names {
    const val COARSE = "coarse"
    const val WORDS = "words"
    const val CLASSIFIER = "classifier"
    const val DEFAULT = CLASSIFIER
    const val SPECIFIC = 0.5f
    val ALL = listOf(COARSE, WORDS, CLASSIFIER)

    fun inUse(
        stored: String,
        tables: Boolean,
    ): String = if (tables) stored else COARSE
}

object Categories {
    val ALL = listOf("furniture", "animals", "people", "other")
    val DEFAULT = listOf("furniture", "animals", "other")

    fun parse(text: String?): List<String>? {
        if (text == null) return null
        val listed = if (text.isEmpty()) emptyList() else text.split(",")
        return if (listed.all { it in ALL } && listed.toSet().size == listed.size) listed else null
    }
}

class WordsSchedule(
    private val intervalMs: Long = 1_000,
) {
    private val named = HashMap<Int, Long>()

    fun due(
        ids: List<Int>,
        nowMs: Long,
    ): Int? {
        named.keys.retainAll(ids.toSet())
        return ids.firstOrNull { it !in named } ?: ids.firstOrNull { nowMs - named.getValue(it) >= intervalMs }
    }

    fun asked(
        id: Int,
        nowMs: Long,
    ) {
        named[id] = nowMs
    }

    fun clear() = named.clear()
}

object CropBox {
    const val MIN_SIDE = 64
    private const val PAD = 0.1

    fun of(
        box: IntArray,
        width: Int,
        height: Int,
    ): IntArray? {
        if (box.size != 4 || width < MIN_SIDE || height < MIN_SIDE) return null
        if (box[2] <= box[0] || box[3] <= box[1]) return null
        val w = max(((box[2] - box[0]) * (1 + 2 * PAD)).roundToInt(), MIN_SIDE)
        val h = max(((box[3] - box[1]) * (1 + 2 * PAD)).roundToInt(), MIN_SIDE)
        val cx = (box[0] + box[2]) / 2
        val cy = (box[1] + box[3]) / 2
        val sideW = min(w, width)
        val sideH = min(h, height)
        val left = (cx - sideW / 2).coerceIn(0, width - sideW)
        val top = (cy - sideH / 2).coerceIn(0, height - sideH)
        return intArrayOf(left, top, left + sideW, top + sideH)
    }
}

class NameCounts {
    private var objects = 0
    private var specific = 0

    @Synchronized
    fun add(
        total: Int,
        named: Int,
    ) {
        objects += total
        specific += named
    }

    @Synchronized
    fun share(): Double? = if (objects == 0) null else Math.round(specific * 1000.0 / objects) / 1000.0

    @Synchronized
    fun clear() {
        objects = 0
        specific = 0
    }
}
