package xyz.nntin.myhome.vision

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import xyz.nntin.myhome.bridge.Bridge
import xyz.nntin.myhome.bridge.BridgeFailure
import xyz.nntin.myhome.bridge.FileTransfers
import xyz.nntin.myhome.drafts.Draft
import xyz.nntin.myhome.drafts.DraftStore
import xyz.nntin.myhome.drafts.Drafts
import java.io.File
import java.nio.file.Files
import java.security.MessageDigest

class VisionAnalysesTest {
    private class MemoryStore : DraftStore {
        val rows = LinkedHashMap<String, Draft>()

        override fun find(captureId: String) = rows[captureId]

        override fun save(draft: Draft) {
            rows[draft.captureId] = draft
        }

        override fun of(principal: String) = rows.values.filter { it.principal == principal }

        override fun all() = rows.values.toList()
    }

    private class FakeAnalyser(
        var analysis: Analysis?,
    ) : Analyser {
        override val library = "mlkit"
        override var labeler = "17.0.9"
        override val detector = "17.0.2"
        var calls = 0
        var during: (() -> Unit)? = null

        override fun analyze(image: File): Analysis? {
            calls++
            assertTrue(image.isFile)
            during?.invoke()
            return analysis
        }
    }

    private val root = Files.createTempDirectory("vision").toFile()
    private val directory = File(root, "drafts")
    private var handles = 0
    private val transfers = FileTransfers(File(root, "transfers")) { "handle-${handles++}" }
    private val drafts = Drafts(MemoryStore(), directory, transfers, "staging") { 10_000L }
    private val capture = "5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e61"
    private val image = ByteArray(5_000) { (it * 7 % 251).toByte() }
    private val chair = AnalysedLabel(92, "Chair", 0.91f)
    private val analysis =
        Analysis(
            1600,
            1200,
            listOf(AnalysedLabel(66, "Person", 0.7f), chair, AnalysedLabel(1, "Bonfire", Float.NaN)),
            listOf(AnalysedObject(intArrayOf(-10, 100, 500, 1300), listOf(AnalysedLabel(2, "Home good", 0.8f)))),
            123.4,
        )
    private val analyser = FakeAnalyser(analysis)
    private val vision = VisionAnalyses(drafts, analyser)

    private fun sha(bytes: ByteArray) = Bridge.hex(MessageDigest.getInstance("SHA-256").digest(bytes))

    private fun put(owner: String = "owner") {
        val handle = transfers.begin(owner, image.size.toLong(), sha(image))
        transfers.append(owner, handle, 0, image)
        transfers.commit(owner, handle)
        drafts.put(owner, capture, handle, JSONObject())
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

    @Test
    fun aPhotoIsAnalysedOnceAndItsStoredResultAnsweredAgain() {
        put()
        val first = vision.analyze("owner", capture)
        val second = vision.analyze("owner", capture)
        assertEquals(1, analyser.calls)
        assertEquals(first.toString(), second.toString())
        assertEquals(capture, first.getString("captureId"))
        assertEquals(sha(image), first.getString("inputSha256"))
        assertEquals("17.0.9", first.getJSONObject("analyser").getString("labeler"))
        assertTrue(File(directory, "$capture.analysis.json").isFile)
    }

    @Test
    fun anotherAnalyserVersionAnalysesAgain() {
        put()
        vision.analyze("owner", capture)
        analyser.labeler = "17.1.0"
        assertEquals("17.1.0", vision.analyze("owner", capture).getJSONObject("analyser").getString("labeler"))
        assertEquals(2, analyser.calls)
    }

    @Test
    fun labelsAreRankedBoundedAndFiniteAndBoxesStayInTheImage() {
        put()
        val result = vision.analyze("owner", capture)
        val labels = result.getJSONArray("labels")
        assertEquals(2, labels.length())
        assertEquals("Chair", labels.getJSONObject(0).getString("text"))
        assertEquals(0.91, labels.getJSONObject(0).getDouble("confidence"), 1e-9)
        val box = result.getJSONArray("objects").getJSONObject(0).getJSONArray("box")
        assertEquals(listOf(0, 100, 500, 1200), (0 until 4).map { box.getInt(it) })
        assertEquals(JSONObject.NULL, result.getJSONArray("objects").getJSONObject(0).get("trackingId"))
        val many = List(30) { AnalysedLabel(it, "label $it", it / 30f) }
        assertEquals(VisionAnalyses.MAX_LABELS, VisionAnalyses.labelsOf(many, VisionAnalyses.MAX_LABELS).length())
        assertEquals(null, VisionAnalyses.boxOf(intArrayOf(10, 10, 10, 20), 100, 100))
    }

    @Test
    fun anotherPrincipalsPhotoIsNotAnalysed() {
        put()
        refused("not-authorized") { vision.analyze("someone else", capture) }
        refused("not-authorized") { vision.analyze("owner", "11111111-2222-4333-8444-555555555555") }
        assertEquals(0, analyser.calls)
    }

    @Test
    fun anImageThatCannotBeReadIsSaidSoAndNothingIsStored() {
        put()
        analyser.analysis = null
        refused("integrity-failed") { vision.analyze("owner", capture) }
        assertFalse(File(directory, "$capture.analysis.json").exists())
    }

    @Test
    fun aSecondAnalysisWhileOneRunsIsBusy() {
        put()
        analyser.during = { refused("busy") { vision.analyze("owner", capture) } }
        vision.analyze("owner", capture)
        assertEquals(1, analyser.calls)
    }

    @Test
    fun theStoredResultGoesWithTheDraft() {
        put()
        vision.analyze("owner", capture)
        drafts.discard("owner", capture)
        assertFalse(File(directory, "$capture.analysis.json").exists())
        refused("invalid-request") { vision.analyze("owner", capture) }
    }
}
