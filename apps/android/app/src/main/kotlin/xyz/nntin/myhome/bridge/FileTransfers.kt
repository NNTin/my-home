package xyz.nntin.myhome.bridge

import java.io.File
import java.io.RandomAccessFile
import java.security.MessageDigest

class FileTransfers(
    private val directory: File,
    private val newHandle: () -> String,
) {
    private class Transfer(
        val owner: String,
        val size: Long,
        val sha256: String,
        val file: File,
        var received: Long = 0,
        var committed: Boolean = false,
    )

    private val transfers = HashMap<String, Transfer>()

    init {
        directory.listFiles()?.forEach { it.delete() }
    }

    @Synchronized
    fun begin(
        owner: String,
        size: Long,
        sha256: String,
    ): String {
        if (size !in 1..MAX_FILE_BYTES) {
            throw BridgeFailure("invalid-request", "a file is 1 byte to $MAX_FILE_BYTES bytes")
        }
        if (!SHA256.matches(sha256)) throw BridgeFailure("invalid-request", "sha256 is 64 lowercase hex digits")
        val pending = transfers.values.filter { !it.committed }.sumOf { it.size }
        if (pending + size > MAX_PENDING_BYTES || directory.usableSpaceOrZero() < size) {
            throw BridgeFailure("storage-full", "there is no room for this file")
        }
        directory.mkdirs()
        val handle = newHandle()
        val file = File(directory, "$handle.part")
        file.delete()
        transfers[handle] = Transfer(owner, size, sha256, file)
        return handle
    }

    @Synchronized
    fun append(
        owner: String,
        handle: String,
        offset: Long,
        bytes: ByteArray,
    ): Long {
        val transfer = owned(owner, handle)
        if (transfer.committed) throw BridgeFailure("invalid-request", "the file is already committed")
        if (bytes.isEmpty() || bytes.size > MAX_CHUNK_BYTES) {
            throw BridgeFailure("invalid-request", "a chunk is 1 byte to $MAX_CHUNK_BYTES bytes")
        }
        if (offset < 0 || offset > transfer.received) {
            throw BridgeFailure("invalid-request", "the next chunk starts at ${transfer.received}")
        }
        if (offset + bytes.size > transfer.size) {
            throw BridgeFailure("invalid-request", "the chunk runs past the file's size")
        }
        RandomAccessFile(transfer.file, "rw").use { file ->
            if (offset < transfer.received) {
                val again = ByteArray(minOf(bytes.size.toLong(), transfer.received - offset).toInt())
                file.seek(offset)
                file.readFully(again)
                if (!again.contentEquals(bytes.copyOf(again.size))) {
                    throw BridgeFailure("integrity-failed", "this offset already holds other bytes")
                }
                if (offset + bytes.size <= transfer.received) return transfer.received
            }
            file.seek(transfer.received)
            file.write(bytes, (transfer.received - offset).toInt(), (offset + bytes.size - transfer.received).toInt())
            file.fd.sync()
            transfer.received = offset + bytes.size
        }
        return transfer.received
    }

    @Synchronized
    fun commit(
        owner: String,
        handle: String,
    ): Long {
        val transfer = owned(owner, handle)
        if (transfer.committed) return transfer.size
        if (transfer.received != transfer.size || digestOf(transfer.file) != transfer.sha256) {
            throw BridgeFailure("integrity-failed", "the file is not complete or not the one that was announced")
        }
        val published = File(directory, "$handle.bin")
        if (!transfer.file.renameTo(published)) throw BridgeFailure("storage-full", "the file could not be published")
        transfers[handle] = Transfer(owner, transfer.size, transfer.sha256, published, transfer.size, true)
        return transfer.size
    }

    @Synchronized
    fun read(
        owner: String,
        handle: String,
        offset: Long,
        length: Int,
    ): ByteArray {
        val transfer = owned(owner, handle)
        if (!transfer.committed) throw BridgeFailure("invalid-request", "the file is not committed")
        if (length !in 1..MAX_CHUNK_BYTES || offset < 0 || offset >= transfer.size) {
            throw BridgeFailure("invalid-request", "a read is 1 byte to $MAX_CHUNK_BYTES bytes inside the file")
        }
        val bytes = ByteArray(minOf(length.toLong(), transfer.size - offset).toInt())
        RandomAccessFile(transfer.file, "r").use { file ->
            file.seek(offset)
            file.readFully(bytes)
        }
        return bytes
    }

    @Synchronized
    fun size(
        owner: String,
        handle: String,
    ): Long = committed(owner, handle).size

    @Synchronized
    fun digest(
        owner: String,
        handle: String,
    ): String = committed(owner, handle).sha256

    @Synchronized
    fun take(
        owner: String,
        handle: String,
        to: File,
    ) {
        val transfer = committed(owner, handle)
        to.parentFile?.mkdirs()
        to.delete()
        if (!transfer.file.renameTo(to)) throw BridgeFailure("storage-full", "the file could not be kept")
        transfers.remove(handle)
    }

    @Synchronized
    fun bytes(
        owner: String,
        handle: String,
        most: Long,
    ): ByteArray {
        val transfer = committed(owner, handle)
        if (transfer.size > most) throw BridgeFailure("invalid-request", "the file is larger than $most bytes")
        return transfer.file.readBytes()
    }

    private fun committed(
        owner: String,
        handle: String,
    ): Transfer {
        val transfer = owned(owner, handle)
        if (!transfer.committed) throw BridgeFailure("invalid-request", "the file is not committed")
        return transfer
    }

    @Synchronized
    fun release(
        owner: String,
        handle: String,
    ) {
        val transfer = owned(owner, handle)
        transfer.file.delete()
        transfers.remove(handle)
    }

    private fun owned(
        owner: String,
        handle: String,
    ): Transfer {
        val transfer = transfers[handle]
        if (transfer == null || transfer.owner != owner) {
            throw BridgeFailure("not-authorized", "no such file of this principal")
        }
        return transfer
    }

    private fun digestOf(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        return Bridge.hex(digest.digest())
    }

    private fun File.usableSpaceOrZero(): Long = (if (exists()) this else parentFile ?: this).usableSpace

    companion object {
        const val MAX_CHUNK_BYTES = 96 * 1024
        const val MAX_FILE_BYTES = 64L * 1024 * 1024
        const val MAX_PENDING_BYTES = 256L * 1024 * 1024
        private val SHA256 = Regex("[0-9a-f]{64}")
    }
}
