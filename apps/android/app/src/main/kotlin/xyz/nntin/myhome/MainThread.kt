package xyz.nntin.myhome

object MainThread {
    private const val OWN = "xyz.nntin.myhome."
    private const val BINDER = "android.os.Binder"
    private val reading =
        listOf("android.os.StrictMode", "dalvik.system.", "libcore.", "java.", "sun.", "android.system.")
    private val platform = listOf("android.", "com.android.", "dalvik.", "java.", "javax.", "libcore.", "sun.")

    fun violation(
        kind: String,
        frames: List<StackTraceElement>,
    ): String = "main thread: $kind ${where(frames)}"

    private fun where(frames: List<StackTraceElement>): String {
        val own = frames.firstOrNull { it.className.startsWith(OWN) }
        if (own != null) return "at ${named(own)}"
        val served = frames.indexOfFirst { it.className == BINDER && it.methodName.startsWith("execTransact") }
        if (served > 0) {
            val transact = frames.subList(0, served).indexOfLast { it.methodName == "onTransact" }
            val method = if (transact > 0) frames[transact - 1] else null
            return if (method == null) "in another process" else "in another process, serving ${named(method)}"
        }
        val reader = frames.firstOrNull { frame -> reading.none { frame.className.startsWith(it) } }
        val library = frames.firstOrNull { frame -> platform.none { frame.className.startsWith(it) } }
        val first = reader ?: frames.lastOrNull() ?: return "at an unknown place"
        if (library == null || library == first) return "at ${named(first)}"
        return "at ${named(first)} from ${named(library)}"
    }

    private fun named(frame: StackTraceElement) =
        "${frame.className.substringAfterLast('.')}.${frame.methodName}:${frame.lineNumber}"
}
