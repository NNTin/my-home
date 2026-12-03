package xyz.nntin.myhome

object ChannelReport {
    fun text(
        app: String,
        fromThisProcess: Boolean,
        steps: List<String>,
    ): String {
        val source =
            when {
                steps.isEmpty() -> "No step is recorded: open the app once, then this log again."
                fromThisProcess -> "Steps since the app started:"
                else -> "Steps of the app's last start (it was stopped since):"
            }
        return (listOf("### Channel log of the app", "", "- app: $app", "", source, "", "```") + steps + "```")
            .joinToString("\n")
    }
}
