package xyz.nntin.myhome.camera

import xyz.nntin.myhome.bridge.BridgeFailure
import java.io.File

class MeasureCaptures(
    private val directory: File,
) {
    private val active = HashSet<String>()

    init {
        sweep()
    }

    @Synchronized
    fun begin(captureId: String): File {
        if (!ID.matches(captureId)) throw BridgeFailure("invalid-request", "no such capture")
        if (!directory.isDirectory && !directory.mkdirs()) throw BridgeFailure("storage-full", "there is no room")
        active += captureId
        owned(captureId).forEach { it.delete() }
        return image(captureId)
    }

    @Synchronized
    fun finish(captureId: String) {
        if (!active.remove(captureId)) return
        owned(captureId).forEach { it.delete() }
    }

    @Synchronized
    fun sweep() {
        directory.listFiles()?.forEach { file ->
            val owner = ownerOf(file)
            if (owner != null && owner !in active) file.delete()
        }
    }

    private fun owned(captureId: String): List<File> =
        directory.listFiles()?.filter { ownerOf(it) == captureId }.orEmpty()

    private fun ownerOf(file: File): String? =
        if (file.isFile) FILE.matchEntire(file.name)?.groupValues?.get(1) else null

    private fun image(captureId: String) = File(directory, "$captureId.jpg")

    companion object {
        private const val UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
        private val ID = Regex(UUID)
        private val FILE = Regex("($UUID)\\.jpg(?:\\.upright)?")
    }
}
