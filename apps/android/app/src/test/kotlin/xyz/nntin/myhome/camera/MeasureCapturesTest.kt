package xyz.nntin.myhome.camera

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
import xyz.nntin.myhome.drafts.Draft
import xyz.nntin.myhome.drafts.DraftStore
import xyz.nntin.myhome.drafts.Drafts
import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.security.MessageDigest

class MeasureCapturesTest {
    private class MemoryStore : DraftStore {
        val rows = LinkedHashMap<String, Draft>()

        override fun find(captureId: String) = rows[captureId]

        override fun save(draft: Draft) {
            rows[draft.captureId] = draft
        }

        override fun of(principal: String) = rows.values.filter { it.principal == principal }

        override fun all() = rows.values.toList()
    }

    private val root = Files.createTempDirectory("measure").toFile()
    private val temporary = File(root, "cache/measurements")
    private val persistent = File(root, "files/captures")
    private val draftsDirectory = File(root, "files/drafts")
    private val transfers = FileTransfers(File(root, "files/transfers")) { "handle" }
    private val store = MemoryStore()
    private val unbound = "0b8f3c1e-2d4a-4e6f-8a1b-3c5d7e9f1a2b"
    private val other = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d"
    private val bound = "5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e61"
    private val older = "1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9"
    private val shot = ByteArray(4_000) { (it * 13 % 251).toByte() }
    private val upright = ByteArray(3_500) { (it * 5 % 239).toByte() }
    private val photo = ByteArray(6_000) { (it * 7 % 241).toByte() }

    private fun sha(bytes: ByteArray) = Bridge.hex(MessageDigest.getInstance("SHA-256").digest(bytes))

    private fun drafts() = Drafts(store, draftsDirectory, transfers, "staging") { 10_000L }

    private fun taken(
        captures: MeasureCaptures,
        id: String,
    ): File = captures.begin(id).also { it.writeBytes(shot) }

    private fun normalizing(file: File) = File(file.parentFile, "${file.name}.upright").also { it.writeBytes(upright) }

    private fun <T> measuring(
        captures: MeasureCaptures,
        id: String,
        file: File,
        read: (File) -> T,
    ): T =
        try {
            read(file)
        } finally {
            captures.finish(id)
        }

    private fun names(directory: File) = directory.list().orEmpty().sorted()

    private fun boundDraft(): Drafts {
        val drafts = drafts()
        drafts.begin("owner", bound, JSONObject().put("source", "android-camerax")).writeBytes(photo)
        drafts.persisting(bound, photo.size.toLong(), sha(photo))
        drafts.published(bound)
        return drafts
    }

    private fun assertDraftReadable(drafts: Drafts) {
        val summary = drafts.get("owner", bound)
        assertEquals("ready", summary.getString("state"))
        assertEquals(photo.size.toLong(), summary.getLong("bytes"))
        assertEquals(sha(photo), summary.getString("sha256"))
        assertArrayEquals(photo, drafts.read("owner", bound, false, 0, photo.size))
    }

    @Test
    fun anUnboundCaptureIsTakenOutsideThePersistentFiles() {
        val file = MeasureCaptures(temporary).begin(unbound)
        assertEquals(File(temporary, "$unbound.jpg"), file)
        assertFalse(file.path.startsWith(persistent.path))
        assertFalse(file.path.startsWith(draftsDirectory.path))
    }

    @Test
    fun aMeasuredCaptureReturnsItsMeasurementsAndLeavesNoImage() {
        val captures = MeasureCaptures(temporary)
        val file = taken(captures, unbound)
        val measured =
            measuring(captures, unbound, file) {
                normalizing(it).renameTo(it)
                JSONObject().put("bytes", it.length()).put("sha256", sha(it.readBytes()))
            }
        assertEquals(upright.size.toLong(), measured.getLong("bytes"))
        assertEquals(sha(upright), measured.getString("sha256"))
        assertEquals(emptyList<String>(), names(temporary))
    }

    @Test
    fun aFailedNormalizationOrAnalysisLeavesNoImageOnceItsReaderIsDone() {
        val captures = MeasureCaptures(temporary)
        val file = taken(captures, unbound)
        try {
            measuring(captures, unbound, file) {
                normalizing(it)
                assertEquals(listOf("$unbound.jpg", "$unbound.jpg.upright"), names(temporary))
                throw IOException("the analysis failed")
            }
            fail("the analysis should have failed")
        } catch (_: IOException) {
            assertEquals(emptyList<String>(), names(temporary))
        }
        captures.finish(unbound)
        assertEquals(emptyList<String>(), names(temporary))
    }

    @Test
    fun aFailedOrCancelledShotLeavesNoImage() {
        val captures = MeasureCaptures(temporary)
        taken(captures, unbound)
        captures.finish(unbound)
        assertEquals(emptyList<String>(), names(temporary))
        captures.begin(other)
        captures.finish(other)
        assertEquals(emptyList<String>(), names(temporary))
    }

    @Test
    fun anInterruptedCaptureLeavesNoOrphanAfterTheNextStartupAndOnlyIts() {
        val drafts = boundDraft()
        persistent.mkdirs()
        File(persistent, "$older.jpg").writeBytes(shot)
        val before = MeasureCaptures(temporary)
        normalizing(taken(before, unbound))
        File(temporary, "notes.txt").writeText("not a capture")
        File(temporary, "$other.jpg").mkdirs()

        val after = MeasureCaptures(temporary)

        assertEquals(listOf("$other.jpg", "notes.txt"), names(temporary))
        assertEquals(listOf("$older.jpg"), names(persistent))
        assertArrayEquals(shot, File(persistent, "$older.jpg").readBytes())
        assertDraftReadable(drafts)
        assertDraftReadable(drafts())
        after.sweep()
        assertDraftReadable(drafts())
    }

    @Test
    fun cleanupNeverRemovesAnActiveCapture() {
        val captures = MeasureCaptures(temporary)
        val active = taken(captures, unbound)
        normalizing(active)
        captures.sweep()
        assertEquals(listOf("$unbound.jpg", "$unbound.jpg.upright"), names(temporary))
        taken(captures, other)
        captures.finish(other)
        assertEquals(listOf("$unbound.jpg", "$unbound.jpg.upright"), names(temporary))
        assertArrayEquals(shot, active.readBytes())
    }

    @Test
    fun finishingABoundCaptureLeavesItsDraftReadable() {
        val drafts = boundDraft()
        val captures = MeasureCaptures(temporary)
        captures.finish(bound)
        captures.sweep()
        assertDraftReadable(drafts)
        assertTrue(File(draftsDirectory, "$bound.jpg").isFile)
    }

    @Test
    fun anIdThatIsNotACaptureIsRefused() {
        val captures = MeasureCaptures(temporary)
        for (id in listOf("../drafts/$bound", "$unbound/..", "", unbound.uppercase())) {
            try {
                captures.begin(id)
                fail("$id should have been refused")
            } catch (failure: BridgeFailure) {
                assertEquals("invalid-request", failure.code)
            }
        }
    }
}
