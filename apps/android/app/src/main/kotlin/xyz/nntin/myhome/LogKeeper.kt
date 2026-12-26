package xyz.nntin.myhome

import java.util.concurrent.atomic.AtomicBoolean

class LogKeeper(
    private val text: () -> String,
    private val write: (String) -> Unit,
    private val later: (delayMs: Long, task: () -> Unit) -> Unit,
) {
    private val waiting = AtomicBoolean(false)

    fun changed() {
        if (waiting.compareAndSet(false, true)) later(QUIET_MS, ::keep)
    }

    fun flush() = later(0L, ::keep)

    private fun keep() {
        if (waiting.compareAndSet(true, false)) write(text())
    }

    companion object {
        const val QUIET_MS = 500L
    }
}
