package xyz.nntin.myhome.drafts

import org.json.JSONArray
import org.json.JSONObject
import xyz.nntin.myhome.bridge.Bridge
import xyz.nntin.myhome.bridge.BridgeFailure
import xyz.nntin.myhome.bridge.FileTransfers
import java.io.File
import java.io.RandomAccessFile
import java.security.MessageDigest

class Drafts(
    private val store: DraftStore,
    private val directory: File,
    private val transfers: FileTransfers,
    private val environment: String,
    private val nowMs: () -> Long,
) {
    init {
        directory.mkdirs()
        store.all().forEach(::reconciled)
        val holding = store.all().filter { it.state in DraftStates.holdingFiles }
        val held = holding.map { it.captureId }.toSet()
        directory.listFiles()?.filter { it.name.substringBefore('.') !in held }?.forEach { it.delete() }
    }

    @Synchronized
    fun put(
        principal: String,
        captureId: String,
        handle: String,
        meta: JSONObject,
    ): JSONObject {
        val text = metaText(meta)
        val known = store.find(captureId)
        if (known != null) {
            if (known.principal != principal) refuse("not-authorized", "no such capture of this principal")
            if (known.sha256 != transfers.digest(principal, handle)) {
                refuse("integrity-failed", "this capture already holds another image")
            }
            transfers.release(principal, handle)
            return summary(known)
        }
        val pending = store.all().filter { it.state in DraftStates.holdingFiles }.sumOf { it.bytes }
        val size = transfers.size(principal, handle)
        if (pending + size > MAX_PENDING_BYTES) refuse("storage-full", "there is no room for another capture")
        val sha256 = transfers.digest(principal, handle)
        transfers.take(principal, handle, original(captureId))
        val draft = Draft(captureId, principal, DraftStates.READY, text, size, sha256, createdAtMs = nowMs())
        store.save(draft)
        return summary(draft)
    }

    @Synchronized
    fun begin(
        principal: String,
        captureId: String,
        meta: JSONObject,
    ): File {
        val text = metaText(meta)
        val known = store.find(captureId)
        if (known != null && (known.principal != principal || known.state != DraftStates.FAILED)) {
            refuse("invalid-request", "this capture was already begun")
        }
        val pending = store.all().filter { it.state in DraftStates.holdingFiles }.sumOf { it.bytes }
        if (pending + CAPTURE_RESERVE_BYTES > MAX_PENDING_BYTES || directory.usableSpace < CAPTURE_RESERVE_BYTES) {
            refuse("storage-full", "there is no room for another capture")
        }
        store.save(Draft(captureId, principal, DraftStates.CAPTURING, text, 0, "", createdAtMs = nowMs()))
        return capturing(captureId)
    }

    @Synchronized
    fun persisting(
        captureId: String,
        bytes: Long,
        sha256: String,
    ) {
        val draft = store.find(captureId)
        if (draft == null || draft.state != DraftStates.CAPTURING) {
            refuse("invalid-request", "no capture is being taken")
        }
        store.save(draft.copy(state = DraftStates.PERSISTING, bytes = bytes, sha256 = sha256))
    }

    @Synchronized
    fun published(captureId: String): JSONObject {
        val draft = store.find(captureId)
        if (draft == null || draft.state != DraftStates.PERSISTING) {
            refuse("invalid-request", "no capture is being kept")
        }
        if (!capturing(captureId).renameTo(original(captureId))) refuse("storage-full", "the photo could not be kept")
        val ready = draft.copy(state = DraftStates.READY)
        store.save(ready)
        return summary(ready)
    }

    @Synchronized
    fun failed(
        captureId: String,
        code: String,
    ) {
        val draft = store.find(captureId) ?: return
        if (draft.state != DraftStates.CAPTURING && draft.state != DraftStates.PERSISTING) return
        store.save(draft.copy(state = DraftStates.FAILED, lastFailure = code))
        capturing(captureId).delete()
        deleteFiles(captureId)
    }

    @Synchronized
    fun list(principal: String): JSONObject {
        val drafts = JSONArray()
        store.of(principal).sortedByDescending { it.createdAtMs }.forEach { drafts.put(summary(it)) }
        return JSONObject().put("captures", drafts)
    }

    @Synchronized
    fun get(
        principal: String,
        captureId: String,
    ): JSONObject = summary(owned(principal, captureId)).put("meta", JSONObject(owned(principal, captureId).meta))

    @Synchronized
    fun update(
        principal: String,
        captureId: String,
        meta: JSONObject,
    ): JSONObject {
        val draft = owned(principal, captureId)
        if (draft.state !in DraftStates.editable) refuse("invalid-request", "a ${draft.state} capture is not edited")
        prepared(captureId).delete()
        val edited =
            draft.copy(
                state = DraftStates.READY,
                meta = metaText(meta),
                frozenMeta = null,
                inputSha256 = null,
                metadataSha256 = null,
                lastFailure = null,
            )
        store.save(edited)
        return summary(edited)
    }

    @Synchronized
    fun read(
        principal: String,
        captureId: String,
        prepared: Boolean,
        offset: Long,
        length: Int,
    ): ByteArray {
        val draft = owned(principal, captureId)
        val file = if (prepared) prepared(captureId) else original(captureId)
        if (draft.state !in DraftStates.holdingFiles || !file.isFile) {
            refuse("invalid-request", "the capture holds no such file")
        }
        if (length !in 1..FileTransfers.MAX_CHUNK_BYTES || offset < 0 || offset >= file.length()) {
            refuse("invalid-request", "a read is 1 byte to ${FileTransfers.MAX_CHUNK_BYTES} bytes inside the file")
        }
        val bytes = ByteArray(minOf(length.toLong(), file.length() - offset).toInt())
        RandomAccessFile(file, "r").use { opened ->
            opened.seek(offset)
            opened.readFully(bytes)
        }
        return bytes
    }

    @Synchronized
    fun freeze(
        principal: String,
        captureId: String,
        handle: String,
        frozenMeta: String,
    ): JSONObject {
        val draft = owned(principal, captureId)
        if (frozenMeta.toByteArray(Charsets.UTF_8).size > MAX_META_BYTES) {
            refuse("invalid-request", "the metadata is too large")
        }
        val input = transfers.digest(principal, handle)
        val metadata = sha256(frozenMeta)
        if (draft.state in DraftStates.frozen) {
            if (draft.inputSha256 != input || draft.metadataSha256 != metadata) {
                refuse("invalid-request", "the capture is frozen with another upload")
            }
            transfers.release(principal, handle)
            return frozen(draft)
        }
        if (draft.state != DraftStates.READY) refuse("invalid-request", "a ${draft.state} capture is not frozen")
        transfers.take(principal, handle, prepared(captureId))
        val now =
            draft.copy(
                state = DraftStates.UPLOADING,
                frozenMeta = frozenMeta,
                inputSha256 = input,
                metadataSha256 = metadata,
                lastFailure = null,
            )
        store.save(now)
        return frozen(now)
    }

    @Synchronized
    fun report(
        principal: String,
        captureId: String,
        outcome: String,
    ): JSONObject {
        val draft = owned(principal, captureId)
        if (outcome !in DraftStates.outcomes) refuse("invalid-request", "no such outcome of an upload")
        if (draft.state !in DraftStates.frozen) {
            refuse("invalid-request", "a ${draft.state} capture is not being uploaded")
        }
        val now = draft.copy(state = outcome, lastFailure = outcome)
        store.save(now)
        return summary(now)
    }

    @Synchronized
    fun retry(
        principal: String,
        captureId: String,
    ): JSONObject {
        val draft = owned(principal, captureId)
        if (draft.state !in DraftStates.retried) refuse("invalid-request", "a ${draft.state} capture is not retried")
        val now = draft.copy(state = DraftStates.UPLOADING)
        store.save(now)
        return frozen(now)
    }

    @Synchronized
    fun acknowledge(
        principal: String,
        captureId: String,
        receipt: JSONObject,
    ): JSONObject {
        val draft = owned(principal, captureId)
        if (draft.state == DraftStates.UPLOADED) return summary(draft)
        if (draft.state !in DraftStates.frozen) {
            refuse("invalid-request", "a ${draft.state} capture has no upload to confirm")
        }
        val matches =
            receipt.opt("captureId") == captureId &&
                receipt.opt("principalId") == principal &&
                receipt.opt("environment") == environment &&
                receipt.opt("inputSha256") == draft.inputSha256 &&
                receipt.opt("metadataSha256") == draft.metadataSha256
        if (!matches) refuse("integrity-failed", "the receipt is not this capture's upload")
        val now = draft.copy(state = DraftStates.UPLOADED, lastFailure = null)
        store.save(now)
        deleteFiles(captureId)
        return summary(now)
    }

    @Synchronized
    fun discard(
        principal: String,
        captureId: String,
    ): JSONObject {
        val draft = owned(principal, captureId)
        if (draft.state == DraftStates.DISCARDED) return summary(draft)
        if (draft.state !in DraftStates.discardable) {
            refuse("invalid-request", "a ${draft.state} capture is not discarded")
        }
        val now = draft.copy(state = DraftStates.DISCARDED)
        store.save(now)
        deleteFiles(captureId)
        return summary(now)
    }

    @Synchronized
    fun analysable(
        principal: String,
        captureId: String,
    ): Analysable {
        val draft = owned(principal, captureId)
        if (draft.state !in DraftStates.analysable) refuse("invalid-request", "a ${draft.state} capture has no image")
        return Analysable(original(captureId), draft.sha256, analysis(captureId))
    }

    private fun owned(
        principal: String,
        captureId: String,
    ): Draft {
        val draft = store.find(captureId)
        if (draft == null || draft.principal != principal) refuse("not-authorized", "no such capture of this principal")
        return draft
    }

    private fun summary(draft: Draft): JSONObject =
        JSONObject()
            .put("captureId", draft.captureId)
            .put("state", draft.state)
            .put("bytes", draft.bytes)
            .put("sha256", draft.sha256.ifEmpty { JSONObject.NULL })
            .put("ageMs", (nowMs() - draft.createdAtMs).coerceAtLeast(0))
            .put("lastFailure", draft.lastFailure ?: JSONObject.NULL)

    private fun frozen(draft: Draft): JSONObject =
        summary(draft)
            .put("meta", draft.frozenMeta)
            .put("inputSha256", draft.inputSha256)
            .put("metadataSha256", draft.metadataSha256)
            .put("preparedBytes", prepared(draft.captureId).length())

    private fun metaText(meta: JSONObject): String {
        val text = meta.toString()
        if (text.toByteArray(Charsets.UTF_8).size > MAX_META_BYTES) {
            refuse("invalid-request", "the metadata is too large")
        }
        return text
    }

    private fun reconciled(draft: Draft) {
        val id = draft.captureId
        when (draft.state) {
            DraftStates.CAPTURING -> failed(id, "cancelled")
            DraftStates.PERSISTING -> recovered(draft)
            else -> Unit
        }
    }

    private fun recovered(draft: Draft) {
        val id = draft.captureId
        val kept = original(id)
        val taken = capturing(id)
        if (!kept.isFile && taken.isFile && digestOf(taken) == draft.sha256) taken.renameTo(kept)
        if (kept.isFile && kept.length() == draft.bytes && digestOf(kept) == draft.sha256) {
            taken.delete()
            store.save(draft.copy(state = DraftStates.READY))
        } else {
            failed(id, "integrity-failed")
        }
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

    private fun capturing(captureId: String) = File(directory, "$captureId.capture")

    private fun original(captureId: String) = File(directory, "$captureId.jpg")

    private fun prepared(captureId: String) = File(directory, "$captureId.prepared.jpg")

    private fun analysis(captureId: String) = File(directory, "$captureId.analysis.json")

    private fun deleteFiles(captureId: String) {
        original(captureId).delete()
        prepared(captureId).delete()
        analysis(captureId).delete()
    }

    private fun sha256(text: String): String =
        Bridge.hex(MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8)))

    private fun refuse(
        code: String,
        message: String,
    ): Nothing = throw BridgeFailure(code, message)

    companion object {
        const val MAX_META_BYTES = 32 * 1024
        const val MAX_PENDING_BYTES = 256L * 1024 * 1024
        const val CAPTURE_RESERVE_BYTES = 32L * 1024 * 1024
    }
}
