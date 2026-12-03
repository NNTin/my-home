package xyz.nntin.myhome

import org.junit.Assert.assertEquals
import org.junit.Test

class ChannelReportTest {
    private val app = "xyz.nntin.myhome.staging 0.4.2 (40)"

    @Test
    fun theStepsOfThisProcessArePasteReadyMarkdown() {
        val steps = listOf("+0 ms launch", "+9 ms channel: ready")
        val text = ChannelReport.text(app, fromThisProcess = true, steps = steps)
        assertEquals(
            listOf(
                "### Channel log of the app",
                "",
                "- app: xyz.nntin.myhome.staging 0.4.2 (40)",
                "",
                "Steps since the app started:",
                "",
                "```",
                "+0 ms launch",
                "+9 ms channel: ready",
                "```",
            ).joinToString("\n"),
            text,
        )
    }

    @Test
    fun stepsReadFromTheFileAreSaidToBeOfTheLastStart() {
        val text = ChannelReport.text(app, fromThisProcess = false, steps = listOf("+0 ms launch"))
        assertEquals(true, text.contains("Steps of the app's last start (it was stopped since):"))
    }

    @Test
    fun noStepSaysWhatToDo() {
        val text = ChannelReport.text(app, fromThisProcess = false, steps = emptyList())
        assertEquals(true, text.contains("No step is recorded: open the app once, then this log again."))
    }
}
