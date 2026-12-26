package xyz.nntin.myhome

class ChannelLog(
    private val capacity: Int = CAPACITY,
    private val changed: () -> Unit = {},
) {
    private val steps = ArrayDeque<String>()
    private val counts = LinkedHashMap<String, Int>()
    private var first: Long? = null
    private var dropped = 0

    @Synchronized
    fun add(
        atMs: Long,
        step: String,
    ) {
        val start = first ?: atMs.also { first = it }
        if (steps.size == capacity) {
            steps.removeFirst()
            dropped += 1
        }
        steps.addLast("+${atMs - start} ms ${step.take(MAX_STEP)}")
        changed()
    }

    @get:Synchronized
    val started: Boolean
        get() = first != null

    @Synchronized
    fun count(what: String) {
        counts[what] = (counts[what] ?: 0) + 1
    }

    @Synchronized
    fun lines(): List<String> {
        val before = if (dropped == 0) emptyList() else listOf("$dropped earlier steps are not kept")
        return before + steps + counts.map { (what, times) -> "$times × $what" }
    }

    companion object {
        const val CAPACITY = 200
        const val MAX_STEP = 160

        fun navigation(event: Int): String =
            when (event) {
                1 -> "started"
                2 -> "finished"
                3 -> "failed"
                4 -> "aborted"
                5 -> "tab shown"
                6 -> "tab hidden"
                else -> "event $event"
            }

        fun posted(result: Int): String =
            when (result) {
                0 -> "sent"
                -1 -> "refused: not allowed"
                -2 -> "refused: the browser's service failed"
                -3 -> "refused: no channel to send on"
                else -> "result $result"
            }
    }
}
