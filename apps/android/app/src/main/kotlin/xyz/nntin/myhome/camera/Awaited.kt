package xyz.nntin.myhome.camera

import xyz.nntin.myhome.bridge.BridgeFailure

class Awaited<T : Any> {
    private var value: T? = null
    private var failure: BridgeFailure? = null
    private val waiting = ArrayList<(T?, BridgeFailure?) -> Unit>()

    fun whenKnown(done: (T?, BridgeFailure?) -> Unit) {
        val known =
            synchronized(this) {
                if (value == null && failure == null) waiting.add(done)
                value != null || failure != null
            }
        if (known) done(value, failure)
    }

    fun ready(found: T) = settle(found, null)

    fun failed(why: BridgeFailure) = settle(null, why)

    private fun settle(
        found: T?,
        why: BridgeFailure?,
    ) {
        val told =
            synchronized(this) {
                if (value != null || failure != null) return
                value = found
                failure = why
                waiting.toList().also { waiting.clear() }
            }
        for (done in told) done(found, why)
    }
}
