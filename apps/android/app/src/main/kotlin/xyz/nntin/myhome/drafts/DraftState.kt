package xyz.nntin.myhome.drafts

enum class DraftState(
    val wire: String,
) {
    CAPTURING("capturing"),
    PERSISTING("persisting"),
    FAILED("failed"),
    READY("ready"),
    UPLOADING("uploading"),
    AUTH_REQUIRED("auth-required"),
    RETRYABLE("retryable"),
    REFUSED("refused"),
    CONFLICTED("conflicted"),
    UPLOADED("uploaded"),
    DISCARDED("discarded"),
    ;

    val isFrozen: Boolean
        get() = this in frozen

    companion object {
        val editable = setOf(READY, REFUSED)
        val frozen = setOf(UPLOADING, AUTH_REQUIRED, RETRYABLE)
        val outcomes = setOf(AUTH_REQUIRED, RETRYABLE, REFUSED, CONFLICTED)
        val retried = setOf(AUTH_REQUIRED, RETRYABLE)
        val discardable = setOf(READY, RETRYABLE, AUTH_REQUIRED, REFUSED, CONFLICTED, FAILED)
        val holdingFiles =
            setOf(CAPTURING, PERSISTING, READY, UPLOADING, AUTH_REQUIRED, RETRYABLE, REFUSED, CONFLICTED)
        val analysable = holdingFiles - setOf(CAPTURING, PERSISTING)

        fun of(wire: String): DraftState? = entries.firstOrNull { it.wire == wire }
    }
}
