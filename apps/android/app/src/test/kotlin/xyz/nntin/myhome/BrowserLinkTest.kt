package xyz.nntin.myhome

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Collections
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class BrowserLinkTest {
    private val thread = Executors.newSingleThreadExecutor { task -> Thread(task, "browser") }
    private val notes = Collections.synchronizedList(mutableListOf<String>())
    private val calls = Collections.synchronizedList(mutableListOf<Pair<String, String>>())
    private val link = BrowserLink(thread) { notes += it }

    @After
    fun stop() {
        thread.shutdownNow()
    }

    private fun called(what: String) {
        calls += what to Thread.currentThread().name
    }

    private fun drained() {
        thread.shutdown()
        assertTrue(thread.awaitTermination(5, TimeUnit.SECONDS))
    }

    @Test
    fun aConnectionCallsTheBrowserOnItsOwnThreadInOrder() {
        link.connected(
            warmup = {
                called("warm-up")
                true
            },
            newSession = {
                called("session")
                "session"
            },
        ) { created -> called("created $created") }
        link.call { called("channel") }
        drained()
        assertEquals(
            listOf("warm-up", "session", "created session", "channel").map { it to "browser" },
            calls.toList(),
        )
        assertEquals(listOf("warm-up: true", "session: created"), notes.toList())
    }

    @Test
    fun aSessionTheBrowserDoesNotGiveIsNotedAndHandedOnAsNone() {
        link.connected<String>(warmup = { false }, newSession = { null }) { created -> called("created $created") }
        drained()
        assertEquals(listOf("created null" to "browser"), calls.toList())
        assertEquals(listOf("warm-up: false", "session: the browser gave none"), notes.toList())
    }
}
