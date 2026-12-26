package xyz.nntin.myhome

import org.junit.Assert.assertEquals
import org.junit.Test

class MainThreadTest {
    private fun frame(
        owner: String,
        method: String,
        line: Int,
    ) = StackTraceElement(owner, method, "Source.kt", line)

    @Test
    fun aViolationIsNamedByTheAppsOwnFrameNearestToIt() {
        val frames =
            listOf(
                frame("java.io.File", "exists", 829),
                frame("android.app.ContextImpl", "getFilesDir", 801),
                frame("xyz.nntin.myhome.bridge.Ledger", "open", 31),
                frame("xyz.nntin.myhome.camera.CameraActivity", "onCreate", 89),
                frame("android.app.Activity", "performCreate", 9002),
            )
        assertEquals(
            "main thread: DiskReadViolation at Ledger.open:31",
            MainThread.violation("DiskReadViolation", frames),
        )
    }

    @Test
    fun aViolationOutsideTheAppIsNamedByItsFirstFrame() {
        val frames = listOf(frame("java.io.File", "exists", 829), frame("android.app.Activity", "performCreate", 9002))
        assertEquals(
            "main thread: DiskReadViolation at File.exists:829",
            MainThread.violation("DiskReadViolation", frames),
        )
        assertEquals(
            "main thread: NetworkViolation at an unknown place",
            MainThread.violation("NetworkViolation", emptyList()),
        )
    }
}
