package xyz.nntin.myhome

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class LogKeeperTest {
    private val queued = mutableListOf<Pair<Long, () -> Unit>>()
    private val written = mutableListOf<String>()
    private var text = ""
    private val keeper = LogKeeper({ text }, { written += it }) { delayMs, task -> queued += delayMs to task }

    private fun runQueued() {
        val tasks = queued.toList()
        queued.clear()
        tasks.forEach { (_, task) -> task() }
    }

    @Test
    fun aChangeWritesNothingItselfAndABurstIsOneWriteOfTheLastText() {
        text = "one"
        keeper.changed()
        text = "one\ntwo"
        keeper.changed()
        text = "one\ntwo\nthree"
        keeper.changed()
        assertEquals(emptyList<String>(), written)
        assertEquals(listOf(LogKeeper.QUIET_MS), queued.map { it.first })
        runQueued()
        assertEquals(listOf("one\ntwo\nthree"), written)
    }

    @Test
    fun aChangeAfterAWriteIsWrittenByTheNextOne() {
        text = "one"
        keeper.changed()
        runQueued()
        text = "one\ntwo"
        keeper.changed()
        assertEquals(1, queued.size)
        runQueued()
        assertEquals(listOf("one", "one\ntwo"), written)
    }

    @Test
    fun aFlushWritesWhatWaitsAtOnceAndTheWaitingWriteThenWritesNothing() {
        text = "one"
        keeper.changed()
        keeper.flush()
        assertEquals(listOf(LogKeeper.QUIET_MS, 0L), queued.map { it.first })
        assertEquals(emptyList<String>(), written)
        queued.removeAt(1).second()
        assertEquals(listOf("one"), written)
        runQueued()
        assertEquals(listOf("one"), written)
    }

    @Test
    fun aFlushWithNothingWaitingWritesNothing() {
        keeper.flush()
        runQueued()
        assertEquals(emptyList<String>(), written)
    }

    @Test
    fun aNoteDoesNotTouchTheFileSystemOnTheThreadThatMadeIt() {
        val file = File.createTempFile("channel-log", ".txt")
        val worker = Executors.newSingleThreadScheduledExecutor()
        val writers = mutableListOf<Thread>()
        val done = CountDownLatch(1)
        lateinit var log: ChannelLog
        val kept =
            LogKeeper(
                { log.lines().joinToString("\n") },
                { text ->
                    writers += Thread.currentThread()
                    file.writeText(text)
                    done.countDown()
                },
            ) { delayMs, task -> worker.schedule(Runnable(task), delayMs, TimeUnit.MILLISECONDS) }
        log = ChannelLog(changed = kept::changed)
        try {
            log.add(0, "launch: app 0.4.2 (40)")
            log.add(3, "browser: com.android.chrome, Chrome is the default browser")
            log.add(9, "service: connected to com.android.chrome")
            assertEquals(0L, file.length())
            assertTrue(done.await(10, TimeUnit.SECONDS))
            assertEquals(1, writers.size)
            assertNotEquals(Thread.currentThread(), writers.single())
            assertEquals(log.lines(), file.readLines())
        } finally {
            worker.shutdownNow()
            file.delete()
        }
    }
}
