package xyz.nntin.myhome.bridge

import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

class SurfaceBundles(
    private val directory: File,
) {
    private class Listed(
        val name: String,
        val size: Long,
        val sha256: String,
    )

    @Synchronized
    fun install(
        manifest: JSONObject,
        contentOf: (String) -> ByteArray,
    ): JSONObject {
        val protocol = manifest.opt("surfaceProtocol") as? Int ?: invalid("surfaceProtocol is no whole number")
        if (protocol !in MIN_PROTOCOL..MAX_PROTOCOL) {
            throw BridgeFailure("unsupported", "this app shows surfaces of protocol $MIN_PROTOCOL to $MAX_PROTOCOL")
        }
        val files = listed(manifest)
        val entry = manifest.opt("entry") as? String ?: invalid("entry is no text")
        if (!entry.endsWith(".html") || files.none { it.name == entry }) {
            invalid("the entry is an HTML file of the bundle")
        }
        val bundle = manifest.opt("bundle") as? String ?: invalid("bundle is no text")
        if (bundle != sha256(bundleText(files).toByteArray(Charsets.UTF_8))) {
            throw BridgeFailure("integrity-failed", "the bundle is not the one its files make")
        }
        val installed = File(directory, bundle)
        if (!File(installed, COMPLETE).isFile) write(installed, files, contentOf, manifest)
        point(bundle)
        directory.listFiles()?.filter { it.isDirectory && it.name != bundle }?.forEach { it.deleteRecursively() }
        return state()
    }

    @Synchronized
    fun current(): File? {
        val pointer = File(directory, CURRENT)
        if (!pointer.isFile) return null
        val installed = File(directory, pointer.readText().trim())
        return installed.takeIf { BUNDLE.matches(it.name) && File(it, COMPLETE).isFile }
    }

    @Synchronized
    fun state(): JSONObject {
        val installed = current()
        val manifest = installed?.let { JSONObject(File(it, COMPLETE).readText()) }
        return JSONObject()
            .put("bundle", installed?.name ?: JSONObject.NULL)
            .put("surfaceProtocol", manifest?.optInt("surfaceProtocol") ?: JSONObject.NULL)
    }

    private fun listed(manifest: JSONObject): List<Listed> {
        val array = manifest.optJSONArray("files") ?: invalid("files is no list")
        if (array.length() !in 1..MAX_FILES) invalid("a surface has 1 to $MAX_FILES files")
        val files = ArrayList<Listed>()
        for (index in 0 until array.length()) {
            val file = array.optJSONObject(index) ?: invalid("a file is no object")
            val name = file.opt("name") as? String ?: invalid("a file has no name")
            val size = file.opt("size") as? Int ?: invalid("a file has no size")
            val sha256 = file.opt("sha256") as? String ?: invalid("a file has no sha256")
            if (!NAME.matches(name) || !SHA256.matches(sha256) || size < 1) invalid("a file is named, sized and hashed")
            files.add(Listed(name, size.toLong(), sha256))
        }
        if (files.map { it.name }.toSet().size != files.size) invalid("a file is listed once")
        if (files.sumOf { it.size } > MAX_BYTES) invalid("a surface is at most $MAX_BYTES bytes")
        return files
    }

    private fun write(
        installed: File,
        files: List<Listed>,
        contentOf: (String) -> ByteArray,
        manifest: JSONObject,
    ) {
        val staging = File(directory, "${installed.name}.part")
        staging.deleteRecursively()
        if (!staging.mkdirs()) throw BridgeFailure("storage-full", "the surface could not be kept")
        try {
            for (file in files) {
                val content = contentOf(file.name)
                if (content.size.toLong() != file.size || sha256(content) != file.sha256) {
                    throw BridgeFailure("integrity-failed", "${file.name} is not the file the manifest names")
                }
                File(staging, file.name).writeBytes(content)
            }
            File(staging, COMPLETE).writeText(manifest.toString())
            installed.deleteRecursively()
            if (!staging.renameTo(installed)) throw BridgeFailure("storage-full", "the surface could not be kept")
        } finally {
            staging.deleteRecursively()
        }
    }

    private fun point(bundle: String) {
        val next = File(directory, "$CURRENT.part")
        next.writeText(bundle)
        if (!next.renameTo(File(directory, CURRENT))) {
            throw BridgeFailure("storage-full", "the surface could not be kept")
        }
    }

    private fun bundleText(files: List<Listed>): String =
        files.sortedBy { it.name }.joinToString("") { "${it.name} ${it.size} ${it.sha256}\n" }

    private fun sha256(bytes: ByteArray): String = Bridge.hex(MessageDigest.getInstance("SHA-256").digest(bytes))

    private fun invalid(message: String): Nothing = throw BridgeFailure("invalid-request", message)

    companion object {
        const val MIN_PROTOCOL = 1
        const val MAX_PROTOCOL = 1
        const val MAX_FILES = 16
        const val MAX_BYTES = 4L * 1024 * 1024
        private const val CURRENT = "current"
        private const val COMPLETE = "manifest.json"
        private val NAME = Regex("[a-z0-9][a-z0-9._-]{0,63}\\.(?:html|css|js)")
        private val SHA256 = Regex("[0-9a-f]{64}")
        private val BUNDLE = SHA256
    }
}
