package xyz.nntin.myhome.bridge

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import xyz.nntin.myhome.drafts.Draft
import xyz.nntin.myhome.drafts.DraftStore
import xyz.nntin.myhome.drafts.Drafts
import xyz.nntin.myhome.vision.Analyser
import xyz.nntin.myhome.vision.Analysis
import xyz.nntin.myhome.vision.DetectedFrame
import xyz.nntin.myhome.vision.LiveDetections
import xyz.nntin.myhome.vision.LiveDetector
import xyz.nntin.myhome.vision.VisionAnalyses
import java.io.File
import java.nio.file.Files

class BridgeTest {
    private val fixtures = JSONObject(File("../../../packages/shared/test-fixtures/android/bridge.json").readText())

    private val host =
        object : BridgeHost {
            var prepared = 0

            override fun appInfo(methods: List<String>) = JSONObject().put("methods", methods.size)

            override fun prepareCapture(principal: String?): JSONObject {
                prepared++
                return JSONObject().put("operationId", "prepared")
            }

            override fun captures() = JSONObject().put("captures", 0)

            override fun thermal() = JSONObject().put("status", "none")

            override fun log() = JSONObject().put("lines", 0)

            val shown = ArrayList<List<String>>()

            override fun show(categories: List<String>) {
                shown.add(categories)
            }
        }

    private val session = Session("staging", emptyMap(), { 0L }) { "0123456789abcdef0123456789abcdef" }
    private val transfers = FileTransfers(Files.createTempDirectory("bridge").toFile()) { "unused" }
    private val store =
        object : DraftStore {
            override fun find(captureId: String): Draft? = null

            override fun save(draft: Draft) = Unit

            override fun of(principal: String): List<Draft> = emptyList()

            override fun all(): List<Draft> = emptyList()
        }
    private val drafts = Drafts(store, Files.createTempDirectory("bridge-drafts").toFile(), transfers, "staging") { 0L }
    private val surfaces = SurfaceBundles(Files.createTempDirectory("bridge-surfaces").toFile())
    private val analyser =
        object : Analyser {
            override val library = "mlkit"
            override val labeler = "test"
            override val detector = "test"

            override fun analyze(image: File): Analysis? = null
        }
    private val detector =
        object : LiveDetector {
            var pictures = 0

            override fun detect(jpeg: ByteArray): DetectedFrame {
                pictures++
                return DetectedFrame(640, 296, emptyList(), 1.0, 20.0)
            }

            override fun release() = pictures > 0
        }
    private val bridge =
        Bridge(host, session, transfers, drafts, surfaces, VisionAnalyses(drafts, analyser), LiveDetections(detector))

    private fun answered(request: Any): JSONObject = JSONObject(bridge.answer(request.toString())!!)

    @Test
    fun everyValidRequestOfTheSharedFixturesIsAnswered() {
        val requests = fixtures.getJSONArray("validRequests")
        for (index in 0 until requests.length()) {
            val request = requests.getJSONObject(index)
            val response = answered(request)
            assertTrue(request.getString("method"), response.getBoolean("ok"))
            assertEquals(request.getString("id"), response.getString("id"))
            assertEquals(1, response.getInt("protocol"))
        }
        assertEquals(1, host.prepared)
    }

    @Test
    fun everyInvalidRequestOfTheSharedFixturesIsRefusedWithItsCode() {
        val cases = fixtures.getJSONArray("invalidRequests")
        for (index in 0 until cases.length()) {
            val case = cases.getJSONObject(index)
            val response = answered(case.getJSONObject("request"))
            assertFalse(case.getString("name"), response.getBoolean("ok"))
            val code = response.getJSONObject("error").getString("code")
            assertEquals(case.getString("name"), case.getString("code"), code)
        }
        assertEquals(0, host.prepared)
    }

    @Test
    fun textWithoutAnIdGetsNoAnswer() {
        val texts = fixtures.getJSONArray("unanswerable")
        for (index in 0 until texts.length()) assertNull(texts.getString(index), bridge.answer(texts.getString(index)))
    }

    @Test
    fun anEchoAnswersTheLengthAndTheDigestOfItsPayload() {
        val echo = fixtures.getJSONObject("echo")
        val request = fixtures.getJSONArray("validRequests").getJSONObject(1)
        val result = answered(request).getJSONObject("result")
        assertEquals(echo.getInt("length"), result.getInt("length"))
        assertEquals(echo.getString("sha256"), result.getString("sha256"))
    }

    private fun shown(show: JSONArray): JSONObject {
        val request = fixtures.getJSONArray("validRequests").getJSONObject(1)
        request.put("method", "vision.show").put("params", JSONObject().put("show", show))
        return answered(request)
    }

    @Test
    fun theCategoriesTheCameraShowsAreKeptOnlyWhenTheyAreKnownAndListedOnce() {
        val kept = shown(JSONArray(listOf("furniture", "other")))
        assertTrue(kept.getBoolean("ok"))
        assertEquals(listOf(listOf("furniture", "other")), host.shown)
        assertTrue(shown(JSONArray()).getBoolean("ok"))
        for (bad in listOf(listOf("faces"), listOf("people", "people"), listOf<Any>(3))) {
            val refused = shown(JSONArray(bad))
            assertFalse(refused.getBoolean("ok"))
            assertEquals("invalid-request", refused.getJSONObject("error").getString("code"))
        }
        assertEquals(2, host.shown.size)
    }

    @Test
    fun anOversizedEnvelopeGetsNoAnswer() {
        val request = fixtures.getJSONArray("validRequests").getJSONObject(1)
        request.put("params", JSONObject().put("payload", "A".repeat(Bridge.MAX_ENVELOPE_CHARS)))
        assertNull(bridge.answer(request.toString()))
    }

    @Test
    fun theOperationRulesHoldForANonce() {
        assertTrue(Rules.nonceShaped("0123456789abcdef0123456789abcdef"))
        assertFalse(Rules.nonceShaped("0123456789ABCDEF0123456789abcdef"))
        assertFalse(Rules.nonceShaped("abc"))
        assertFalse(Rules.nonceShaped(null))
        assertTrue(Rules.launchable("prepared", 1_000, 61_000))
        assertFalse(Rules.launchable("prepared", 1_000, 61_001))
        assertFalse(Rules.launchable("prepared", 1_000, 999))
        assertFalse(Rules.launchable("capturing", 1_000, 2_000))
        assertFalse(Rules.launchable("ready", 1_000, 2_000))
        assertEquals(
            "intent://capture?nonce=0123456789abcdef0123456789abcdef#Intent;scheme=myhome-staging;" +
                "package=xyz.nntin.myhome.staging;end",
            Rules.launchUrl("0123456789abcdef0123456789abcdef", "myhome-staging", "xyz.nntin.myhome.staging"),
        )
    }

    @Test
    fun aFileMethodNeedsABoundPrincipal() {
        val id = "5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e21"
        val page = "0d0f7c9e-3b1c-4e7a-8f0b-6a5f4d3c2b1a"
        val request =
            JSONObject()
                .put("protocol", 1)
                .put("id", id)
                .put("pageInstanceId", page)
                .put("method", "files.begin")
                .put("params", JSONObject().put("size", 10).put("sha256", "a".repeat(64)))
        val response = answered(request)
        assertFalse(response.getBoolean("ok"))
        assertEquals("not-authorized", response.getJSONObject("error").getString("code"))
    }

    @Test
    fun aChallengeIsAnsweredWithItsNonce() {
        val request = fixtures.getJSONArray("validRequests").getJSONObject(0).put("method", "session.challenge")
        val result = answered(request).getJSONObject("result")
        assertEquals("0123456789abcdef0123456789abcdef", result.getString("nonce"))
        assertEquals(60_000L, result.getLong("expiresInMs"))
    }

    @Test
    fun aThermalStatusHasAName() {
        assertEquals("none", Rules.thermalName(0))
        assertEquals("severe", Rules.thermalName(3))
        assertEquals("unknown", Rules.thermalName(42))
    }

    @Test
    fun aPictureOfThePageIsDetectedWithoutABinding() {
        val request = fixtures.getJSONArray("validRequests").getJSONObject(1)
        request.put("method", "vision.detect").put("params", JSONObject().put("jpeg", "/9j/4AAQSkZJRg=="))
        val result = answered(request).getJSONObject("result")
        assertEquals(640, result.getInt("imageWidthPx"))
        assertEquals(0, result.getJSONArray("objects").length())
        assertEquals(1, detector.pictures)
        request.put("method", "vision.release").put("params", JSONObject())
        assertTrue(answered(request).getJSONObject("result").getBoolean("released"))
    }
}
