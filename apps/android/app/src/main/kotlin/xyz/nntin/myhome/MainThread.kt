package xyz.nntin.myhome

object MainThread {
    private const val OWN = "xyz.nntin.myhome."

    fun violation(
        kind: String,
        frames: List<StackTraceElement>,
    ): String {
        val frame = frames.firstOrNull { it.className.startsWith(OWN) } ?: frames.firstOrNull()
        val at = frame?.let { "${it.className.substringAfterLast('.')}.${it.methodName}:${it.lineNumber}" }
        return "main thread: $kind at ${at ?: "an unknown place"}"
    }
}
