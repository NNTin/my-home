package xyz.nntin.myhome.vision

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import xyz.nntin.myhome.bridge.BridgeFailure

class LiveDetectionsTest {
    private class FakeDetector(
        var frame: DetectedFrame?,
    ) : LiveDetector {
        val sizes = ArrayList<Int>()
        var held = false
        var inside: (() -> Unit)? = null

        override fun detect(jpeg: ByteArray): DetectedFrame? {
            sizes.add(jpeg.size)
            held = true
            inside?.invoke()
            return frame
        }

        override fun release(): Boolean {
            val was = held
            held = false
            return was
        }
    }

    private val cat = AnalysedLabel(74, "Cat", 0.91234f)
    private val frame =
        DetectedFrame(
            640,
            296,
            listOf(
                DetectedObject(3, intArrayOf(64, 74, 320, 222), listOf(cat)),
                DetectedObject(null, intArrayOf(-20, 0, 700, 400), emptyList()),
                DetectedObject(4, intArrayOf(100, 100, 100, 180), listOf(cat)),
            ),
            2.34,
            41.26,
        )

    private fun refused(
        code: String,
        run: () -> Unit,
    ) {
        try {
            run()
            fail("expected $code")
        } catch (failure: BridgeFailure) {
            assertEquals(code, failure.code)
        }
    }

    @Test
    fun aPictureIsAnsweredWithBoxesAsSharesOfItAndTheTwoTimes() {
        val detector = FakeDetector(frame)
        val result = LiveDetections(detector).detect("/9j/4AAQSkZJRg==")
        assertEquals(listOf(10), detector.sizes)
        assertEquals(640, result.getInt("imageWidthPx"))
        assertEquals(296, result.getInt("imageHeightPx"))
        assertEquals(2.3, result.getDouble("decodeMs"), 0.0)
        assertEquals(41.3, result.getDouble("detectMs"), 0.0)
        val objects = result.getJSONArray("objects")
        assertEquals(2, objects.length())
        val first = objects.getJSONObject(0)
        assertEquals(3, first.getInt("trackingId"))
        assertEquals("[0.1,0.25,0.5,0.75]", first.getJSONArray("box").toString())
        assertEquals("Cat", first.getJSONArray("labels").getJSONObject(0).getString("text"))
        val second = objects.getJSONObject(1)
        assertTrue(second.isNull("trackingId"))
        assertEquals("[0,0,1,1]", second.getJSONArray("box").toString())
        assertEquals(0, second.getJSONArray("labels").length())
    }

    @Test
    fun whatIsNoPictureIsRefusedBeforeOrAfterTheDetector() {
        val detector = FakeDetector(null)
        val live = LiveDetections(detector)
        refused("invalid-request") { live.detect("not base64!") }
        refused("invalid-request") { live.detect("A".repeat(LiveDetections.MAX_JPEG_CHARS + 4)) }
        assertEquals(emptyList<Int>(), detector.sizes)
        refused("integrity-failed") { live.detect("/9j/4AAQSkZJRg==") }
        detector.frame = frame
        assertEquals(2, live.detect("/9j/4AAQSkZJRg==").getJSONArray("objects").length())
    }

    @Test
    fun onePictureAtATimeAndTheModelIsLetGoOnRelease() {
        val detector = FakeDetector(frame)
        val live = LiveDetections(detector)
        assertFalse(live.release().getBoolean("released"))
        detector.inside = {
            detector.inside = null
            refused("busy") { live.detect("/9j/4AAQSkZJRg==") }
        }
        live.detect("/9j/4AAQSkZJRg==")
        assertEquals(1, detector.sizes.size)
        assertTrue(live.release().getBoolean("released"))
        assertFalse(live.release().getBoolean("released"))
    }

    @Test
    fun atMostFiveObjectsAreAnswered() {
        val many = List(8) { DetectedObject(it, intArrayOf(0, 0, 64, 64), emptyList()) }
        val result = LiveDetections.resultOf(DetectedFrame(640, 296, many, 0.0, 0.0))
        assertEquals(5, result.getJSONArray("objects").length())
    }
}
