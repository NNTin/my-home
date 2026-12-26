package xyz.nntin.myhome

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ChannelLogTest {
    @Test
    fun stepsAreKeptInOrderWithTheTimeSinceTheFirst() {
        val log = ChannelLog()
        log.add(5_000, "launch: app 0.4.2 (40)")
        log.add(5_120, "service: connected to com.android.chrome")
        log.add(7_480, "channel: ready")
        assertEquals(
            listOf(
                "+0 ms launch: app 0.4.2 (40)",
                "+120 ms service: connected to com.android.chrome",
                "+2480 ms channel: ready",
            ),
            log.lines(),
        )
    }

    @Test
    fun messagesAreCountedNotListed() {
        val log = ChannelLog()
        log.add(0, "channel: ready")
        repeat(3) { log.count("message from the page") }
        log.count("answer to the page")
        assertEquals(
            listOf("+0 ms channel: ready", "3 × message from the page", "1 × answer to the page"),
            log.lines(),
        )
    }

    @Test
    fun onlyTheLastStepsAreKeptAndTheLogSaysHowManyAreNot() {
        val log = ChannelLog(capacity = 2)
        log.add(0, "one")
        log.add(1, "two")
        log.add(2, "three")
        assertEquals(listOf("1 earlier steps are not kept", "+1 ms two", "+2 ms three"), log.lines())
    }

    @Test
    fun aLongStepIsCutAndEveryStepSaysThatTheLogChanged() {
        var changes = 0
        val log = ChannelLog(changed = { changes += 1 })
        log.add(0, "x".repeat(500))
        log.add(1, "channel: ready")
        log.count("message from the page")
        assertEquals(2, changes)
        assertEquals("+0 ms " + "x".repeat(ChannelLog.MAX_STEP), log.lines().first())
    }

    @Test
    fun aLogHasStartedOnceItHoldsAStepNotACount() {
        val log = ChannelLog()
        log.count("main thread: DiskReadViolation at LogActivity.onCreate:14")
        assertFalse(log.started)
        log.add(0, "launch: app 0.4.2 (40)")
        assertTrue(log.started)
    }

    @Test
    fun eventsAndResultsHaveNames() {
        assertEquals("started", ChannelLog.navigation(1))
        assertEquals("finished", ChannelLog.navigation(2))
        assertEquals("failed", ChannelLog.navigation(3))
        assertEquals("tab shown", ChannelLog.navigation(5))
        assertEquals("event 9", ChannelLog.navigation(9))
        assertEquals("sent", ChannelLog.posted(0))
        assertEquals("refused: no channel to send on", ChannelLog.posted(-3))
        assertEquals("result 7", ChannelLog.posted(7))
    }
}
