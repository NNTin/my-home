package xyz.nntin.myhome.bridge

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class BridgeTest {
    private val fixtures = JSONObject(File("../../../packages/shared/test-fixtures/android/bridge.json").readText())

    private val host =
        object : BridgeHost {
            var prepared = 0

            override fun appInfo(methods: List<String>) = JSONObject().put("methods", methods.size)

            override fun prepareCapture(): JSONObject {
                prepared++
                return JSONObject().put("operationId", "prepared")
            }

            override fun captures() = JSONObject().put("captures", 0)

            override fun thermal() = JSONObject().put("status", "none")
        }

    private val bridge = Bridge(host)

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
    fun aThermalStatusHasAName() {
        assertEquals("none", Rules.thermalName(0))
        assertEquals("severe", Rules.thermalName(3))
        assertEquals("unknown", Rules.thermalName(42))
    }
}
