package xyz.nntin.myhome.camera

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File

class VisionFramesTest {
    private val fixture = JSONObject(File("../../../packages/shared/test-fixtures/android/vision.json").readText())
    private val input = fixture.getJSONObject("input")

    private fun seenOf(item: JSONObject): Seen {
        val box = item.getJSONArray("box")
        val labels = item.getJSONArray("labels")
        val seen =
            (0 until labels.length()).map {
                val label = labels.getJSONObject(it)
                val confidence = label.opt("confidence")
                val value = if (confidence is Number) confidence.toFloat() else Float.NaN
                SeenLabel(label.getInt("index"), label.getString("text"), value)
            }
        val id = if (item.isNull("trackingId")) null else item.getInt("trackingId")
        return Seen(id, IntArray(4) { box.getInt(it) }, seen)
    }

    private fun frameOf(
        objects: List<Seen>,
        analysedAtMs: Long,
    ) = SeenFrame(objects, input.getInt("imageWidth"), input.getInt("imageHeight"), analysedAtMs)

    private val objects: List<Seen>
        get() {
            val items = input.getJSONArray("objects")
            return (0 until items.length()).map { seenOf(items.getJSONObject(it)) }
        }

    private fun eventOf(
        frames: VisionFrames,
        frame: SeenFrame,
        nowMs: Long,
    ) = frames.event(frame, input.getInt("viewWidth"), input.getInt("viewHeight"), nowMs)

    private fun assertLike(
        expected: Any?,
        actual: Any?,
    ) {
        when (expected) {
            is JSONObject -> {
                val other = actual as JSONObject
                val keys = expected.keys().asSequence().toSet()
                assertEquals(keys, other.keys().asSequence().toSet())
                for (key in keys) assertLike(expected.get(key), other.get(key))
            }

            is JSONArray -> {
                val other = actual as JSONArray
                assertEquals(expected.length(), other.length())
                for (index in 0 until expected.length()) assertLike(expected.get(index), other.get(index))
            }

            is Number -> {
                assertEquals(expected.toDouble(), (actual as Number).toDouble(), 1e-9)
            }

            else -> {
                assertEquals(expected, actual)
            }
        }
    }

    @Test
    fun aFrameIsTheEventTheSurfaceExpects() {
        val frames = VisionFrames(input.getString("operationId"))
        val event = eventOf(frames, frameOf(objects, 1_000), 1_000 + input.getLong("ageMs"))
        assertLike(fixture.getJSONObject("frame"), event)
    }

    @Test
    fun eachEventHasTheNextSequence() {
        val frames = VisionFrames(input.getString("operationId"))
        val first = eventOf(frames, frameOf(objects, 1_000), 1_010)!!
        val second = eventOf(frames, frameOf(emptyList(), 1_100), 1_110)!!
        assertEquals(1, first.getInt("sequence"))
        assertEquals(2, second.getInt("sequence"))
        assertEquals(0, second.getJSONArray("objects").length())
    }

    @Test
    fun aStaleFrameIsDroppedNotSent() {
        val frames = VisionFrames(input.getString("operationId"))
        assertNull(eventOf(frames, frameOf(objects, 1_000), 1_000 + VisionFrames.MAX_AGE_MS + 1))
        assertNull(eventOf(frames, frameOf(objects, 1_000), 999))
        assertEquals(1, eventOf(frames, frameOf(objects, 1_000), 1_500)!!.getInt("sequence"))
    }

    @Test
    fun atMostFiveObjectsAndThreeLabelsEach() {
        val label = SeenLabel(1, "x".repeat(100), 0.5f)
        val many = List(8) { Seen(it, intArrayOf(100, 200, 300, 400), List(6) { label }) }
        val event = eventOf(VisionFrames(input.getString("operationId")), frameOf(many, 0), 10)!!
        val sent = event.getJSONArray("objects")
        assertEquals(5, sent.length())
        val labels = sent.getJSONObject(0).getJSONArray("labels")
        assertEquals(3, labels.length())
        assertEquals(VisionFrames.MAX_LABEL_CHARS, labels.getJSONObject(0).getString("text").length)
    }

    @Test
    fun wordsTravelBesideTheCoarseClassAndTheEventSaysWhichNames() {
        val words = listOf(SeenLabel(92, "Chair", 0.91f))
        val chair = Seen(4, intArrayOf(100, 200, 300, 400), listOf(SeenLabel(2, "Home good", 0.8f)), words)
        val bare = Seen(5, intArrayOf(100, 200, 300, 400), emptyList())
        val frame = SeenFrame(listOf(chair, bare), 480, 640, 0, Names.WORDS)
        val event = eventOf(VisionFrames(input.getString("operationId")), frame, 10)!!
        assertEquals("words", event.getString("names"))
        val first = event.getJSONArray("objects").getJSONObject(0)
        assertEquals("Chair", first.getJSONArray("words").getJSONObject(0).getString("text"))
        assertEquals("Home good", first.getJSONArray("labels").getJSONObject(0).getString("text"))
        assertFalse(event.getJSONArray("objects").getJSONObject(1).has("words"))
    }

    @Test
    fun aStillHasNoTrackingId() {
        val still = Seen(null, intArrayOf(100, 200, 300, 400), emptyList())
        val event = eventOf(VisionFrames(input.getString("operationId")), frameOf(listOf(still), 0), 0)!!
        assertEquals(JSONObject.NULL, event.getJSONArray("objects").getJSONObject(0).get("trackingId"))
    }

    @Test
    fun heatHalvesTheRateThenStopsTheStream() {
        assertEquals(100L, StreamPolicy.intervalMs("none"))
        assertEquals(100L, StreamPolicy.intervalMs("light"))
        assertEquals(100L, StreamPolicy.intervalMs("unknown"))
        assertEquals(200L, StreamPolicy.intervalMs("moderate"))
        for (status in listOf("severe", "critical", "emergency", "shutdown")) {
            assertNull(StreamPolicy.intervalMs(status))
        }
    }
}
