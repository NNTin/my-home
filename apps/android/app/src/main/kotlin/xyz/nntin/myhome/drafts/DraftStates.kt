package xyz.nntin.myhome.drafts

object DraftStates {
    const val CAPTURING = "capturing"
    const val PERSISTING = "persisting"
    const val FAILED = "failed"
    const val READY = "ready"
    const val UPLOADING = "uploading"
    const val AUTH_REQUIRED = "auth-required"
    const val RETRYABLE = "retryable"
    const val REFUSED = "refused"
    const val CONFLICTED = "conflicted"
    const val UPLOADED = "uploaded"
    const val DISCARDED = "discarded"

    val editable = setOf(READY, REFUSED)
    val frozen = setOf(UPLOADING, AUTH_REQUIRED, RETRYABLE)
    val outcomes = setOf(AUTH_REQUIRED, RETRYABLE, REFUSED, CONFLICTED)
    val retried = setOf(AUTH_REQUIRED, RETRYABLE)
    val discardable = setOf(READY, RETRYABLE, AUTH_REQUIRED, REFUSED, CONFLICTED, FAILED)
    val holdingFiles = setOf(CAPTURING, PERSISTING, READY, UPLOADING, AUTH_REQUIRED, RETRYABLE, REFUSED, CONFLICTED)
    val analysable = holdingFiles - setOf(CAPTURING, PERSISTING)
}
