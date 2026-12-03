package xyz.nntin.myhome.drafts

import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import xyz.nntin.myhome.bridge.Bridge
import xyz.nntin.myhome.bridge.BridgeFailure
import xyz.nntin.myhome.bridge.FileTransfers
import java.io.File
import java.nio.file.Files
import java.security.MessageDigest

class DraftsTest {
    private class MemoryStore : DraftStore {
        val rows = LinkedHashMap<String, Draft>()

        override fun find(captureId: String) = rows[captureId]

        override fun save(draft: Draft) {
            rows[draft.captureId] = draft
        }

        override fun of(principal: String) = rows.values.filter { it.principal == principal }

        override fun all() = rows.values.toList()
    }

    private val root = Files.createTempDirectory("drafts").toFile()
    private val directory = File(root, "drafts")
    private var handles = 0
    private val transfers = FileTransfers(File(root, "transfers")) { "handle-${handles++}" }
    private val store = MemoryStore()
    private var now = 10_000L
    private val drafts = Drafts(store, directory, transfers, "staging") { now }
    private val capture = "5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e61"
    private val image = ByteArray(5_000) { (it * 7 % 251).toByte() }
    private val prepared = ByteArray(3_000) { (it * 11 % 241).toByte() }
    private val frozenMeta = """{"id":"$capture","note":"the bed"}"""

    private fun sha(bytes: ByteArray) = Bridge.hex(MessageDigest.getInstance("SHA-256").digest(bytes))

    private fun sent(
        bytes: ByteArray,
        owner: String = "owner",
    ): String {
        val handle = transfers.begin(owner, bytes.size.toLong(), sha(bytes))
        transfers.append(owner, handle, 0, bytes)
        transfers.commit(owner, handle)
        return handle
    }

    private fun refused(
        code: String,
        run: () -> Unit,
    ) {
        try {
            run()
            fail("accepted, and should have been refused as $code")
        } catch (failure: BridgeFailure) {
            assertEquals(code, failure.code)
        }
    }

    private fun put() = drafts.put("owner", capture, sent(image), JSONObject().put("note", "the bed"))

    private fun frozen() = drafts.freeze("owner", capture, sent(prepared), frozenMeta)

    private fun receipt() =
        JSONObject()
            .put("captureId", capture)
            .put("principalId", "owner")
            .put("environment", "staging")
            .put("inputSha256", sha(prepared))
            .put("metadataSha256", sha(frozenMeta.toByteArray()))

    private fun state() = store.rows[capture]!!.state

    @Test
    fun aCaptureIsKeptOnceAndReadBackAsItWas() {
        val summary = put()
        assertEquals("ready", summary.getString("state"))
        assertEquals(sha(image), summary.getString("sha256"))
        assertEquals("ready", put().getString("state"))
        assertEquals(1, store.rows.size)
        assertArrayEquals(image.copyOfRange(100, 600), drafts.read("owner", capture, false, 100, 500))
        assertEquals("the bed", drafts.get("owner", capture).getJSONObject("meta").getString("note"))
        refused("integrity-failed") { drafts.put("owner", capture, sent(prepared), JSONObject()) }
    }

    @Test
    fun aCaptureIsSeenOnlyByItsPrincipal() {
        put()
        assertEquals(0, drafts.list("someone-else").getJSONArray("captures").length())
        refused("not-authorized") { drafts.get("someone-else", capture) }
        refused("not-authorized") { drafts.read("someone-else", capture, false, 0, 10) }
        refused("not-authorized") { drafts.discard("someone-else", capture) }
        refused("not-authorized") { drafts.put("someone-else", capture, sent(image, "someone-else"), JSONObject()) }
        assertEquals(1, drafts.list("owner").getJSONArray("captures").length())
    }

    @Test
    fun anUploadIsFrozenOnceWithItsBytesAndItsExactMetadata() {
        put()
        val first = frozen()
        assertEquals("uploading", first.getString("state"))
        assertEquals(sha(prepared), first.getString("inputSha256"))
        assertEquals(sha(frozenMeta.toByteArray()), first.getString("metadataSha256"))
        assertEquals(frozenMeta, first.getString("meta"))
        assertEquals(first.getString("inputSha256"), frozen().getString("inputSha256"))
        refused("invalid-request") { drafts.freeze("owner", capture, sent(image), frozenMeta) }
        refused("invalid-request") { drafts.freeze("owner", capture, sent(prepared), "{}") }
        refused("invalid-request") { drafts.update("owner", capture, JSONObject()) }
        assertArrayEquals(prepared.copyOfRange(0, 100), drafts.read("owner", capture, true, 0, 100))
    }

    @Test
    fun onlyAReceiptOfThisUploadConfirmsItAndThenTheFilesGo() {
        put()
        frozen()
        refused("integrity-failed") { drafts.acknowledge("owner", capture, receipt().put("inputSha256", sha(image))) }
        val another = receipt().put("principalId", "someone-else")
        refused("integrity-failed") { drafts.acknowledge("owner", capture, another) }
        val production = receipt().put("environment", "production")
        refused("integrity-failed") { drafts.acknowledge("owner", capture, production) }
        refused("integrity-failed") { drafts.acknowledge("owner", capture, JSONObject()) }
        assertEquals("uploading", state())
        assertEquals("uploaded", drafts.acknowledge("owner", capture, receipt()).getString("state"))
        assertEquals("uploaded", drafts.acknowledge("owner", capture, receipt()).getString("state"))
        assertEquals(0, directory.listFiles()!!.size)
        refused("invalid-request") { drafts.discard("owner", capture) }
    }

    @Test
    fun aLostAnswerIsConfirmedByItsReceiptLater() {
        put()
        frozen()
        assertEquals("retryable", drafts.report("owner", capture, "retryable").getString("state"))
        assertEquals("uploaded", drafts.acknowledge("owner", capture, receipt()).getString("state"))
    }

    @Test
    fun anUploadThatNeedsASignInOrFailedIsRetriedWithTheSameSnapshot() {
        put()
        val first = frozen()
        drafts.report("owner", capture, "auth-required")
        assertEquals("auth-required", state())
        val again = drafts.retry("owner", capture)
        assertEquals("uploading", again.getString("state"))
        assertEquals(first.getString("inputSha256"), again.getString("inputSha256"))
        assertEquals(first.getString("meta"), again.getString("meta"))
        refused("invalid-request") { drafts.retry("owner", capture) }
        refused("invalid-request") { drafts.report("owner", capture, "uploaded") }
    }

    @Test
    fun aRefusedUploadIsCorrectedAndFrozenAgainAndAConflictedOneOnlyDiscarded() {
        put()
        frozen()
        drafts.report("owner", capture, "refused")
        refused("invalid-request") { drafts.retry("owner", capture) }
        assertEquals("ready", drafts.update("owner", capture, JSONObject().put("note", "corrected")).getString("state"))
        assertEquals("uploading", frozen().getString("state"))
        drafts.report("owner", capture, "conflicted")
        refused("invalid-request") { drafts.retry("owner", capture) }
        refused("invalid-request") { drafts.update("owner", capture, JSONObject()) }
        assertTrue(directory.listFiles()!!.isNotEmpty())
        assertEquals("discarded", drafts.discard("owner", capture).getString("state"))
        assertEquals(0, directory.listFiles()!!.size)
    }

    @Test
    fun aCaptureBeingUploadedIsNotDiscarded() {
        put()
        frozen()
        refused("invalid-request") { drafts.discard("owner", capture) }
        assertTrue(File(directory, "$capture.jpg").isFile)
    }

    @Test
    fun draftsSurviveARestartWithTheirFilesAndStrayFilesDoNot() {
        put()
        File(directory, "stray.jpg").writeBytes(image)
        val restarted = restarted()
        assertFalse(File(directory, "stray.jpg").exists())
        assertArrayEquals(image.copyOfRange(0, 50), restarted.read("owner", capture, false, 0, 50))
        val listed = restarted.list("owner").getJSONArray("captures")
        assertEquals("ready", listed.getJSONObject(0).getString("state"))
    }

    private fun restarted(): Drafts {
        val again = FileTransfers(File(root, "transfers")) { "after" }
        return Drafts(store, directory, again, "staging") { now }
    }

    private fun taken(recorded: ByteArray = image): File {
        val file = drafts.begin("owner", capture, JSONObject().put("source", "android-camerax"))
        file.writeBytes(image)
        drafts.persisting(capture, recorded.size.toLong(), sha(recorded))
        return file
    }

    @Test
    fun aCameraCaptureIsReadyOnlyOnceItsFileIsKept() {
        val file = drafts.begin("owner", capture, JSONObject())
        assertEquals("capturing", state())
        refused("invalid-request") { drafts.published(capture) }
        file.writeBytes(image)
        drafts.persisting(capture, image.size.toLong(), sha(image))
        assertEquals("persisting", state())
        assertEquals("ready", drafts.published(capture).getString("state"))
        assertArrayEquals(image.copyOfRange(0, 10), drafts.read("owner", capture, false, 0, 10))
        refused("invalid-request") { drafts.begin("owner", capture, JSONObject()) }
    }

    @Test
    fun aCaptureThatFailedHoldsNoFileSaysWhyAndIsStillListedAndDismissed() {
        val file = drafts.begin("owner", capture, JSONObject())
        file.writeBytes(image)
        drafts.failed(capture, "camera-unavailable")
        assertEquals("failed", state())
        assertEquals("camera-unavailable", store.rows[capture]!!.lastFailure)
        assertEquals(0, directory.listFiles()!!.size)
        val listed = drafts.list("owner").getJSONArray("captures")
        assertEquals(1, listed.length())
        assertTrue(listed.getJSONObject(0).isNull("sha256"))
        assertEquals(0L, listed.getJSONObject(0).getLong("bytes"))
        assertEquals("camera-unavailable", listed.getJSONObject(0).getString("lastFailure"))
        assertTrue(drafts.get("owner", capture).isNull("sha256"))
        assertEquals("discarded", drafts.discard("owner", capture).getString("state"))
        refused("not-authorized") { drafts.discard("someone-else", capture) }
    }

    @Test
    fun afterAFailedShutterTheSameCaptureIsTakenAgain() {
        drafts.begin("owner", capture, JSONObject()).writeBytes(image.copyOfRange(0, 100))
        drafts.failed(capture, "camera-unavailable")
        refused("invalid-request") { drafts.begin("someone-else", capture, JSONObject()) }
        val file = drafts.begin("owner", capture, JSONObject())
        assertEquals("capturing", state())
        assertEquals(null, store.rows[capture]!!.lastFailure)
        refused("invalid-request") { drafts.begin("owner", capture, JSONObject()) }
        file.writeBytes(image)
        drafts.persisting(capture, image.size.toLong(), sha(image))
        refused("invalid-request") { drafts.begin("owner", capture, JSONObject()) }
        assertEquals("ready", drafts.published(capture).getString("state"))
        assertArrayEquals(image.copyOfRange(0, 10), drafts.read("owner", capture, false, 0, 10))
        refused("invalid-request") { drafts.begin("owner", capture, JSONObject()) }
        assertEquals(1, store.rows.size)
    }

    @Test
    fun aProcessKilledBeforeTheImageArrivedLeavesAFailedCaptureAndNoFile() {
        drafts.begin("owner", capture, JSONObject()).writeBytes(image.copyOfRange(0, 100))
        val again = restarted()
        assertEquals("failed", state())
        assertEquals(0, directory.listFiles()!!.size)
        val listed = again.list("owner").getJSONArray("captures")
        assertTrue(listed.getJSONObject(0).isNull("sha256"))
        assertEquals("discarded", again.discard("owner", capture).getString("state"))
    }

    @Test
    fun aProcessKilledAfterTheFileWasWrittenRecoversThePhoto() {
        taken()
        val again = restarted()
        assertEquals("ready", state())
        assertArrayEquals(image.copyOfRange(0, 50), again.read("owner", capture, false, 0, 50))
        assertEquals(1, directory.listFiles()!!.size)
    }

    @Test
    fun aProcessKilledAfterTheRenameRecoversThePhotoOnce() {
        val file = taken()
        assertTrue(file.renameTo(File(directory, "$capture.jpg")))
        restarted()
        assertEquals("ready", state())
        restarted()
        assertEquals("ready", state())
        assertEquals(1, store.rows.size)
    }

    @Test
    fun aWrittenFileThatIsNotTheRecordedOneIsNotPublished() {
        taken(prepared)
        restarted()
        assertEquals("failed", state())
        assertEquals("integrity-failed", store.rows[capture]!!.lastFailure)
        assertEquals(0, directory.listFiles()!!.size)
    }

    @Test
    fun metadataHasABoundAndThePendingFilesAQuota() {
        val tooLarge = JSONObject().put("note", "x".repeat(40_000))
        refused("invalid-request") { drafts.put("owner", capture, sent(image), tooLarge) }
        store.save(Draft("other", "owner", "ready", "{}", Drafts.MAX_PENDING_BYTES, "a".repeat(64)))
        refused("storage-full") { put() }
    }
}
