package xyz.nntin.myhome

import java.util.concurrent.Executor

class BrowserLink(
    private val thread: Executor,
    private val note: (String) -> Unit,
) {
    fun <S : Any> connected(
        warmup: () -> Boolean,
        newSession: () -> S?,
        created: (S?) -> Unit,
    ) = thread.execute {
        note("warm-up: ${warmup()}")
        val session = newSession()
        note(if (session == null) "session: the browser gave none" else "session: created")
        created(session)
    }

    fun call(step: () -> Unit) = thread.execute(step)
}
