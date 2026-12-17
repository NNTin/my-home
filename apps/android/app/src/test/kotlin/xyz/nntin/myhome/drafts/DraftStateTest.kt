package xyz.nntin.myhome.drafts

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import xyz.nntin.myhome.bridge.Bridge
import xyz.nntin.myhome.bridge.FileTransfers
import java.io.File
import java.nio.file.Files
import java.security.MessageDigest

class DraftStateTest {
    private class MemoryStore : DraftStore {
        val rows = LinkedHashMap<String, Draft>()

        override fun find(captureId: String) = rows[captureId]

        override fun save(draft: Draft) {
            rows[draft.captureId] = draft
        }

        override fun of(principal: String) = rows.values.filter { it.principal == principal }

        override fun all() = rows.values.toList()
    }

    private class Phone {
        val root: File = Files.createTempDirectory("draft-states").toFile()
        val directory = File(root, "drafts")
        private var handles = 0
        val transfers = FileTransfers(File(root, "transfers")) { "handle-${handles++}" }
        val store = MemoryStore()
        var drafts = Drafts(store, directory, transfers, "staging") { 10_000L }

        fun sent(bytes: ByteArray): String {
            val handle = transfers.begin("owner", bytes.size.toLong(), sha(bytes))
            transfers.append("owner", handle, 0, bytes)
            transfers.commit("owner", handle)
            return handle
        }

        fun put() = drafts.put("owner", capture, sent(image), JSONObject().put("note", "the bed"))

        fun frozen() = drafts.freeze("owner", capture, sent(prepared), frozenMeta)

        fun taken(recorded: ByteArray) {
            drafts.begin("owner", capture, JSONObject()).writeBytes(image)
            drafts.persisting(capture, recorded.size.toLong(), sha(recorded))
        }

        fun restarted() {
            drafts = Drafts(store, directory, FileTransfers(File(root, "transfers")) { "after" }, "staging") { 10_000L }
        }

        fun listed(): JSONObject = drafts.get("owner", capture).apply { remove("meta") }

        fun report(outcome: String) = drafts.report("owner", capture, outcome)
    }

    private val fixture = JSONObject(File("../../../packages/shared/test-fixtures/android/states.json").readText())

    private fun sameAs(
        name: String,
        group: String,
        message: JSONObject,
    ) {
        val expected = fixture.getJSONObject(group).getJSONObject(name)
        val actual = JSONObject(message.toString())
        val keys = expected.keys().asSequence().toSet()
        assertEquals("$group \"$name\"", keys, actual.keys().asSequence().toSet())
        for (key in keys) assertEquals("$group \"$name\" $key", expected.get(key), actual.get(key))
    }

    private fun draft(
        name: String,
        message: (Phone) -> JSONObject,
    ) = sameAs(name, "drafts", message(Phone()))

    private fun frozen(
        name: String,
        message: (Phone) -> JSONObject,
    ) = sameAs(name, "frozen", message(Phone()))

    @Test
    fun anUploadingDraftCannotBeBuiltWithoutItsFrozenUpload() {
        assertThrows(IllegalArgumentException::class.java) {
            Draft.Local(capture, "owner", DraftState.UPLOADING, "{}", 5_000, sha(image))
        }
        assertThrows(IllegalArgumentException::class.java) {
            Draft(capture, "owner", "uploading", "{}", 5_000, sha(image))
        }
        val ready = Draft.Local(capture, "owner", DraftState.READY, "{}", 5_000, sha(image))
        assertThrows(IllegalArgumentException::class.java) { ready.moved(DraftState.RETRYABLE) }
        assertThrows(IllegalArgumentException::class.java) { Draft(capture, "owner", "sent", "{}", 5_000, "") }
        val upload = Frozen(frozenMeta, sha(prepared), sha(frozenMeta.toByteArray()))
        val outgoing = ready.sending(upload)
        assertEquals("uploading", outgoing.state)
        assertEquals(upload, outgoing.moved(DraftState.AUTH_REQUIRED).frozen)
        assertEquals(null, outgoing.moved(DraftState.REFUSED).frozen)
    }

    @Test
    fun theWireStringsAreThoseOfThePage() {
        assertEquals(
            listOf(
                "capturing",
                "persisting",
                "failed",
                "ready",
                "uploading",
                "auth-required",
                "retryable",
                "refused",
                "conflicted",
                "uploaded",
                "discarded",
            ),
            DraftState.entries.map { it.wire },
        )
    }

    @Test
    fun aDraftInEveryStateSaysWhatTheAppSaidBefore() {
        draft("capturing") { phone ->
            phone.drafts.begin("owner", capture, JSONObject())
            phone.listed()
        }
        draft("persisting") { phone ->
            phone.taken(image)
            phone.listed()
        }
        draft("failed before its image") { phone ->
            phone.drafts.begin("owner", capture, JSONObject())
            phone.drafts.failed(capture, "camera-unavailable")
            phone.listed()
        }
        draft("failed after its image") { phone ->
            phone.taken(prepared)
            phone.restarted()
            phone.listed()
        }
        draft("ready") { phone -> phone.put() }
        draft("uploading") { phone ->
            phone.put()
            phone.frozen()
            phone.listed()
        }
        for (outcome in listOf("auth-required", "retryable", "refused", "conflicted")) {
            draft(outcome) { phone ->
                phone.put()
                phone.frozen()
                phone.report(outcome)
            }
        }
        draft("uploaded") { phone ->
            phone.put()
            phone.frozen()
            phone.drafts.acknowledge("owner", capture, receipt())
        }
        draft("discarded after it failed") { phone ->
            phone.drafts.begin("owner", capture, JSONObject())
            phone.drafts.failed(capture, "camera-unavailable")
            phone.drafts.discard("owner", capture)
        }
        draft("discarded after a conflict") { phone ->
            phone.put()
            phone.frozen()
            phone.report("conflicted")
            phone.drafts.discard("owner", capture)
        }
    }

    @Test
    fun theNewestCaptureSaysWhatThePageReads() {
        val newest = fixture.getJSONObject("newest")
        val found = Phone().apply { put() }.drafts.newest("owner")
        assertEquals(setOf("capture"), found.keys().asSequence().toSet())
        sameAs("ready", "drafts", found.getJSONObject("capture"))
        val none = Phone().drafts.newest("owner")
        assertEquals(newest.getJSONObject("none").keys().asSequence().toSet(), none.keys().asSequence().toSet())
        assertTrue(newest.getJSONObject("none").isNull("capture"))
        assertTrue(none.isNull("capture"))
        val analysable = fixture.getJSONArray("analysable")
        assertEquals((0 until analysable.length()).map(analysable::getString), DraftState.analysable.map { it.wire })
    }

    @Test
    fun aFrozenUploadSaysWhatTheAppSaidBefore() {
        frozen("frozen") { phone ->
            phone.put()
            phone.frozen()
        }
        frozen("retried after a sign-in") { phone ->
            phone.put()
            phone.frozen()
            phone.report("auth-required")
            phone.drafts.retry("owner", capture)
        }
        for (outcome in listOf("auth-required", "retryable")) {
            frozen(outcome) { phone ->
                phone.put()
                phone.frozen()
                phone.report(outcome)
                phone.frozen()
            }
        }
    }

    private fun receipt() =
        JSONObject()
            .put("captureId", capture)
            .put("principalId", "owner")
            .put("environment", "staging")
            .put("inputSha256", sha(prepared))
            .put("metadataSha256", sha(frozenMeta.toByteArray()))

    companion object {
        val capture = "5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e61"
        val frozenMeta = """{"id":"$capture","note":"the bed"}"""
        val image = ByteArray(5_000) { (it * 7 % 251).toByte() }
        val prepared = ByteArray(3_000) { (it * 11 % 241).toByte() }

        fun sha(bytes: ByteArray): String = Bridge.hex(MessageDigest.getInstance("SHA-256").digest(bytes))
    }
}
