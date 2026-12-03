package xyz.nntin.myhome

class ChannelGate {
    private var validated = false
    private var awaitingChannel = false

    val needsValidation: Boolean
        @Synchronized get() = !validated

    @Synchronized
    fun validation(result: Boolean): Boolean {
        validated = result
        return take()
    }

    @Synchronized
    fun navigationFinished(): Boolean {
        awaitingChannel = true
        return take()
    }

    private fun take(): Boolean {
        if (!validated || !awaitingChannel) return false
        awaitingChannel = false
        return true
    }
}
