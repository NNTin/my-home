package xyz.nntin.myhome.bridge

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Test
import java.nio.file.Files
import java.security.MessageDigest

class FileTransfersTest {
    private val directory = Files.createTempDirectory("transfers").toFile()
    private var handles = 0
    private val transfers = FileTransfers(directory) { "handle-${handles++}" }
    private val bytes = ByteArray(250_000) { (it * 31 % 251).toByte() }
    private val digest = Bridge.hex(MessageDigest.getInstance("SHA-256").digest(bytes))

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

    private fun sent(handle: String): Long {
        var offset = 0
        while (offset < bytes.size) {
            val end = minOf(offset + FileTransfers.MAX_CHUNK_BYTES, bytes.size)
            val chunk = bytes.copyOfRange(offset, end)
            assertEquals(end.toLong(), transfers.append("owner", handle, offset.toLong(), chunk))
            offset = end
        }
        return transfers.commit("owner", handle)
    }

    @Test
    fun aFileSentInChunksIsReadBackAsItWas() {
        val handle = transfers.begin("owner", bytes.size.toLong(), digest)
        assertEquals(bytes.size.toLong(), sent(handle))
        assertEquals(bytes.size.toLong(), transfers.commit("owner", handle))
        assertArrayEquals(bytes.copyOfRange(0, 1000), transfers.read("owner", handle, 0, 1000))
        assertArrayEquals(bytes.copyOfRange(249_000, 250_000), transfers.read("owner", handle, 249_000, 96 * 1024))
    }

    @Test
    fun aChunkSentAgainIsAcceptedAndOtherBytesAtItsOffsetAreNot() {
        val handle = transfers.begin("owner", bytes.size.toLong(), digest)
        val first = bytes.copyOfRange(0, 1000)
        assertEquals(1000L, transfers.append("owner", handle, 0, first))
        assertEquals(1000L, transfers.append("owner", handle, 0, first))
        assertEquals(1500L, transfers.append("owner", handle, 500, bytes.copyOfRange(500, 1500)))
        refused("integrity-failed") { transfers.append("owner", handle, 0, ByteArray(1000)) }
        refused("invalid-request") { transfers.append("owner", handle, 2000, first) }
        val tooLarge = ByteArray(FileTransfers.MAX_CHUNK_BYTES + 1)
        refused("invalid-request") { transfers.append("owner", handle, 1500, tooLarge) }
    }

    @Test
    fun anIncompleteOrOtherFileIsNotPublished() {
        val short = transfers.begin("owner", bytes.size.toLong(), digest)
        transfers.append("owner", short, 0, bytes.copyOfRange(0, 1000))
        refused("integrity-failed") { transfers.commit("owner", short) }
        refused("invalid-request") { transfers.read("owner", short, 0, 10) }
        val other = transfers.begin("owner", 4, digest)
        transfers.append("owner", other, 0, byteArrayOf(1, 2, 3, 4))
        refused("integrity-failed") { transfers.commit("owner", other) }
        refused("invalid-request") { transfers.append("owner", other, 4, byteArrayOf(5)) }
    }

    @Test
    fun aFileBelongsToThePrincipalThatBeganIt() {
        val handle = transfers.begin("owner", bytes.size.toLong(), digest)
        sent(handle)
        refused("not-authorized") { transfers.read("someone-else", handle, 0, 10) }
        refused("not-authorized") { transfers.append("someone-else", handle, 0, byteArrayOf(1)) }
        refused("not-authorized") { transfers.release("someone-else", handle) }
        refused("not-authorized") { transfers.read("owner", "no-such-handle", 0, 10) }
        transfers.release("owner", handle)
        refused("not-authorized") { transfers.read("owner", handle, 0, 10) }
        assertEquals(0, directory.listFiles()!!.size)
    }

    @Test
    fun filesLeftByAnEarlierProcessAreGoneWhenTransfersStartAgain() {
        val committed = transfers.begin("owner", bytes.size.toLong(), digest)
        sent(committed)
        val open = transfers.begin("owner", bytes.size.toLong(), digest)
        transfers.append("owner", open, 0, bytes.copyOfRange(0, 1000))
        assertEquals(2, directory.listFiles()!!.size)
        val restarted = FileTransfers(directory) { "handle-after-restart" }
        assertEquals(0, directory.listFiles()!!.size)
        refused("not-authorized") { restarted.read("owner", committed, 0, 10) }
        val again = restarted.begin("owner", 4, digest)
        assertEquals(4L, restarted.append("owner", again, 0, byteArrayOf(1, 2, 3, 4)))
    }

    @Test
    fun aFileHasASizeWithinTheBoundsAndADigest() {
        refused("invalid-request") { transfers.begin("owner", 0, digest) }
        refused("invalid-request") { transfers.begin("owner", FileTransfers.MAX_FILE_BYTES + 1, digest) }
        refused("invalid-request") { transfers.begin("owner", 10, "abc") }
        repeat(4) { transfers.begin("owner", FileTransfers.MAX_FILE_BYTES, digest) }
        refused("storage-full") { transfers.begin("owner", 1, digest) }
    }
}
