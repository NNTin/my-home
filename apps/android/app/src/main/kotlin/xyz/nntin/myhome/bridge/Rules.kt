package xyz.nntin.myhome.bridge

object Rules {
    const val PREPARED_MS = 60_000L
    private val NONCE = Regex("[0-9a-f]{32}")

    fun nonceShaped(nonce: String?): Boolean = nonce != null && NONCE.matches(nonce)

    fun launchable(
        state: String,
        preparedAtMs: Long,
        nowMs: Long,
    ): Boolean = state == "prepared" && nowMs >= preparedAtMs && nowMs - preparedAtMs <= PREPARED_MS

    fun launchUrl(
        nonce: String,
        scheme: String,
        applicationId: String,
    ): String = "intent://capture?nonce=$nonce#Intent;scheme=$scheme;package=$applicationId;end"

    fun thermalName(status: Int): String =
        when (status) {
            0 -> "none"
            1 -> "light"
            2 -> "moderate"
            3 -> "severe"
            4 -> "critical"
            5 -> "emergency"
            6 -> "shutdown"
            else -> "unknown"
        }
}
