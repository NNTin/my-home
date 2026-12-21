package xyz.nntin.myhome.camera

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import xyz.nntin.myhome.bridge.BridgeFailure

class SurfaceProtocolTest {
    private class FakeCamera : CameraControls {
        val calls = ArrayList<String>()
        var finish: ((BridgeFailure?) -> Unit)? = null
        var streamed: ((BridgeFailure?) -> Unit)? = null

        val started = Awaited<JSONObject>()

        override fun capabilities(done: (JSONObject?, BridgeFailure?) -> Unit) = started.whenKnown(done)

        override fun capture(done: (BridgeFailure?) -> Unit) {
            calls.add("capture")
            finish = done
        }

        override fun zoom(fraction: Double) {
            calls.add("zoom $fraction")
        }

        override fun torch(on: Boolean) {
            calls.add("torch $on")
        }

        override fun streamStart(done: (BridgeFailure?) -> Unit) {
            calls.add("stream start")
            streamed = done
        }

        override fun streamStop() {
            calls.add("stream stop")
        }

        override fun names(mode: String) {
            calls.add("names $mode")
        }

        override fun close() {
            calls.add("close")
        }
    }

    private val camera = FakeCamera()
    private val replies = ArrayList<JSONObject>()
    private val protocol = SurfaceProtocol(camera) { replies.add(JSONObject(it)) }

    private fun send(
        id: Int,
        method: String,
        params: JSONObject = JSONObject(),
    ) {
        val message = JSONObject().put("surface", 1).put("id", id)
        protocol.receive(message.put("method", method).put("params", params).toString())
    }

    private fun code(reply: JSONObject) = reply.getJSONObject("error").getString("code")

    private val has = JSONObject().put("zoom", true).put("torch", false)

    @Test
    fun theCameraSaysWhatItHas() {
        camera.started.ready(has)
        send(1, "camera.capabilities")
        assertTrue(replies[0].getBoolean("ok"))
        assertEquals(1, replies[0].getInt("id"))
        assertTrue(replies[0].getJSONObject("result").getBoolean("zoom"))
        assertFalse(replies[0].getJSONObject("result").getBoolean("torch"))
    }

    @Test
    fun aSurfaceThatAsksBeforeTheCameraStartedIsAnsweredOnceItHas() {
        send(1, "camera.capabilities")
        send(2, "camera.capabilities")
        assertEquals(0, replies.size)
        camera.started.ready(has)
        assertEquals(listOf(1, 2), replies.map { it.getInt("id") })
        assertTrue(replies.all { it.getBoolean("ok") })
        send(3, "camera.capabilities")
        assertEquals(3, replies[2].getInt("id"))
    }

    @Test
    fun aSurfaceThatWaitedIsToldWhenTheCameraDidNotStart() {
        send(1, "camera.capabilities")
        camera.started.failed(BridgeFailure("permission-denied", "the camera did not start"))
        assertFalse(replies[0].getBoolean("ok"))
        assertEquals("permission-denied", code(replies[0]))
        camera.started.ready(has)
        send(2, "camera.capabilities")
        assertEquals("permission-denied", code(replies[1]))
    }

    @Test
    fun aCaptureIsAnsweredWhenThePhotoIsKeptNotWhenTheShutterIsPressed() {
        send(2, "camera.capture")
        assertEquals(listOf("capture"), camera.calls)
        assertEquals(0, replies.size)
        camera.finish!!(null)
        assertTrue(replies[0].getBoolean("ok"))
        assertEquals(2, replies[0].getInt("id"))
    }

    @Test
    fun aCaptureThatFailedSaysWhy() {
        send(3, "camera.capture")
        camera.finish!!(BridgeFailure("storage-full", "no room"))
        assertFalse(replies[0].getBoolean("ok"))
        assertEquals("storage-full", code(replies[0]))
    }

    @Test
    fun zoomTorchAndCloseReachTheCameraWithValidValuesOnly() {
        send(4, "camera.zoom", JSONObject().put("fraction", 0.5))
        send(5, "camera.torch", JSONObject().put("on", true))
        send(6, "camera.close")
        assertEquals(listOf("zoom 0.5", "torch true", "close"), camera.calls)
        send(7, "camera.zoom", JSONObject().put("fraction", 1.5))
        send(8, "camera.zoom", JSONObject().put("fraction", "far"))
        send(9, "camera.torch", JSONObject().put("on", "yes"))
        send(10, "camera.close", JSONObject().put("force", true))
        assertEquals(3, camera.calls.size)
        val refused = replies.drop(3).map(::code)
        assertEquals(List(4) { "invalid-request" }, refused)
    }

    @Test
    fun aMethodOutsideTheSurfaceProtocolIsUnsupported() {
        send(11, "files.read")
        send(12, "captures.newest")
        val other = JSONObject().put("surface", 2).put("id", 13).put("method", "camera.close")
        protocol.receive(other.put("params", JSONObject()).toString())
        assertEquals(listOf("unsupported", "unsupported", "unsupported"), replies.map(::code))
        assertEquals(0, camera.calls.size)
    }

    @Test
    fun textWithoutAUsableIdGetsNoAnswer() {
        protocol.receive("not json")
        protocol.receive("{\"surface\":1,\"method\":\"camera.close\",\"params\":{}}")
        protocol.receive("{\"surface\":1,\"id\":0,\"method\":\"camera.close\",\"params\":{}}")
        protocol.receive("{\"surface\":1,\"id\":\"1\",\"method\":\"camera.close\",\"params\":{}}")
        protocol.receive("x".repeat(SurfaceProtocol.MAX_MESSAGE_CHARS + 1))
        assertEquals(0, replies.size)
        assertEquals(0, camera.calls.size)
    }

    @Test
    fun aMessageWithAnExtraKeyIsRefused() {
        val message = JSONObject().put("surface", 1).put("id", 14).put("method", "camera.close")
        protocol.receive(message.put("params", JSONObject()).put("path", "/sdcard").toString())
        assertEquals("invalid-request", code(replies[0]))
        assertEquals(0, camera.calls.size)
    }

    @Test
    fun theStreamStartsWhenTheCameraSaysItHasStarted() {
        send(15, "vision.stream.start")
        assertEquals(listOf("stream start"), camera.calls)
        assertEquals(0, replies.size)
        camera.streamed!!(null)
        assertTrue(replies[0].getBoolean("ok"))
        assertEquals(15, replies[0].getInt("id"))
    }

    @Test
    fun aRefusedStartSaysWhy() {
        send(16, "vision.stream.start")
        camera.streamed!!(BridgeFailure("busy", "too warm"))
        assertEquals("busy", code(replies[0]))
    }

    @Test
    fun theStreamStopsAtOnceAndTakesNoParameters() {
        send(17, "vision.stream.stop")
        assertTrue(replies[0].getBoolean("ok"))
        send(18, "vision.stream.stop", JSONObject().put("now", true))
        send(19, "vision.stream.start", JSONObject().put("rate", 30))
        assertEquals(listOf("stream stop"), camera.calls)
        assertEquals(listOf("invalid-request", "invalid-request"), replies.drop(1).map(::code))
    }

    @Test
    fun anEventIsAMessageWithoutAnId() {
        protocol.event("vision.state", JSONObject().put("state", "running").put("reason", JSONObject.NULL))
        val event = replies[0]
        assertEquals(setOf("surface", "event", "data"), event.keys().asSequence().toSet())
        assertEquals(1, event.getInt("surface"))
        assertEquals("vision.state", event.getString("event"))
        assertEquals("running", event.getJSONObject("data").getString("state"))
    }

    @Test
    fun theNamesAreOneOfTheThreeWays() {
        for ((id, mode) in listOf("coarse", "words", "classifier").withIndex()) {
            send(20 + id, "vision.names", JSONObject().put("names", mode))
        }
        assertEquals(listOf("names coarse", "names words", "names classifier"), camera.calls)
        send(30, "vision.names", JSONObject().put("names", "imagenet"))
        send(31, "vision.names", JSONObject().put("names", 2))
        send(32, "vision.names")
        assertEquals(3, camera.calls.size)
        assertEquals(List(3) { "invalid-request" }, replies.drop(3).map(::code))
    }
}
