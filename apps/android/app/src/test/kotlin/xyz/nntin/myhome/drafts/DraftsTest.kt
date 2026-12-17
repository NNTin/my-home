package xyz.nntin.myhome.drafts

import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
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

    private fun uuid(n: Int) = "00000000-0000-4000-8000-%012x".format(n)

    private fun kept(
        id: Int,
        kind: DraftState,
        createdAtMs: Long,
        principal: String = "owner",
    ) {
        val upload = Frozen(frozenMeta, sha(prepared), sha(frozenMeta.toByteArray()))
        store.save(Draft.of(uuid(id), principal, kind, "{}", 5_000, sha(image), null, createdAtMs, upload))
    }

    private fun terminal(
        count: Int,
        from: Int,
        after: Long,
        principal: String = "owner",
    ) = repeat(count) {
        kept(from + it, if (it % 2 == 0) DraftState.UPLOADED else DraftState.DISCARDED, after + 1 + it, principal)
    }

    private fun newest(principal: String = "owner"): String? {
        val answer = drafts.newest(principal)
        assertEquals(setOf("capture"), answer.keys().asSequence().toSet())
        return if (answer.isNull("capture")) null else answer.getJSONObject("capture").getString("captureId")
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
        assertTrue(drafts.newest("someone-else").isNull("capture"))
        refused("not-authorized") { drafts.get("someone-else", capture) }
        refused("not-authorized") { drafts.read("someone-else", capture, false, 0, 10) }
        refused("not-authorized") { drafts.discard("someone-else", capture) }
        refused("not-authorized") { drafts.put("someone-else", capture, sent(image, "someone-else"), JSONObject()) }
        assertEquals(capture, newest())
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
        assertEquals("ready", restarted.newest("owner").getJSONObject("capture").getString("state"))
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
    fun aCaptureThatFailedHoldsNoFileSaysWhyAndIsDismissed() {
        val file = drafts.begin("owner", capture, JSONObject())
        file.writeBytes(image)
        drafts.failed(capture, "camera-unavailable")
        assertEquals("failed", state())
        assertEquals("camera-unavailable", store.rows[capture]!!.lastFailure)
        assertEquals(0, directory.listFiles()!!.size)
        assertNull(newest())
        val failed = drafts.get("owner", capture)
        assertTrue(failed.isNull("sha256"))
        assertEquals(0L, failed.getLong("bytes"))
        assertEquals("camera-unavailable", failed.getString("lastFailure"))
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
        assertTrue(again.get("owner", capture).isNull("sha256"))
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

    @Test
    fun theNewestEligibleCaptureIsFoundAt0And1And500And501Records() {
        assertNull(newest())
        kept(9_999, DraftState.READY, 1_000)
        assertEquals(uuid(9_999), newest())
        terminal(499, 1, 1_000)
        assertEquals(500, store.of("owner").size)
        assertEquals(uuid(9_999), newest())
        terminal(1, 500, 2_000)
        assertEquals(501, store.of("owner").size)
        assertEquals(uuid(9_999), newest())
        terminal(501, 10_001, 0, "no-photo")
        assertNull(newest("no-photo"))
    }

    @Test
    fun anEligibleCaptureBehindMoreThan500NewerTerminalOnesIsStillFoundAndTheAnswerStaysOneCapture() {
        kept(9_999, DraftState.REFUSED, 1_000)
        terminal(2_000, 1, 1_000)
        assertEquals(uuid(9_999), newest())
        assertTrue(drafts.newest("owner").toString().length < 400)
    }

    @Test
    fun equalTimestampsGoToTheGreaterCaptureIdWhateverTheOrderTheyWereKept() {
        kept(1, DraftState.READY, 5_000, "a")
        kept(2, DraftState.CONFLICTED, 5_000, "a")
        kept(4, DraftState.UPLOADING, 5_000, "b")
        kept(3, DraftState.READY, 5_000, "b")
        kept(5, DraftState.UPLOADED, 5_000, "b")
        assertEquals(uuid(2), newest("a"))
        assertEquals(uuid(4), newest("b"))
    }

    @Test
    fun onlyCapturesWithAnImageAreTheNewest() {
        for (kind in DraftState.entries) {
            val principal = "only-${kind.wire}"
            kept(1_000 + kind.ordinal, kind, 1_000, principal)
            assertEquals(kind.wire, kind in DraftState.analysable, newest(principal) != null)
        }
    }

    @Test
    fun theNewestIsNeverAnotherAccountsCapture() {
        kept(1, DraftState.READY, 1_000)
        kept(2, DraftState.READY, 9_000, "someone-else")
        assertEquals(uuid(1), newest())
        assertEquals(uuid(2), newest("someone-else"))
        assertNull(newest("nobody"))
    }

    @Test
    fun askingForTheNewestChangesNothingAndDeletesNothing() {
        put()
        terminal(3, 1, 20_000)
        val rows = store.rows.toMap()
        val files = directory.listFiles()!!.map { it.name to it.length() }.toSet()
        repeat(3) { assertEquals(capture, newest()) }
        assertEquals(rows, store.rows.toMap())
        assertEquals(files, directory.listFiles()!!.map { it.name to it.length() }.toSet())
    }
}
