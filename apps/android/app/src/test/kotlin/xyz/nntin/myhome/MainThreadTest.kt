package xyz.nntin.myhome

import org.junit.Assert.assertEquals
import org.junit.Test

class MainThreadTest {
    private fun frame(
        owner: String,
        method: String,
        line: Int,
    ) = StackTraceElement(owner, method, "Source.kt", line)

    private val read =
        listOf(
            frame("android.os.StrictMode\$AndroidBlockGuardPolicy", "onReadFromDisk", 1677),
            frame("libcore.io.BlockGuardOs", "access", 74),
            frame("java.io.File", "exists", 829),
        )

    @Test
    fun aViolationIsNamedByTheAppsOwnFrameNearestToIt() {
        val frames =
            read +
                listOf(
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
    fun aReadInAnotherProcessIsNamedByTheCallItServed() {
        val frames =
            read +
                listOf(
                    frame("android.app.SharedPreferencesImpl", "awaitLoadedLocked", 283),
                    frame("org.chromium.chrome.browser.customtabs.CustomTabsConnection", "warmup", 512),
                    frame("androidx.browser.customtabs.CustomTabsService\$1", "warmup", 77),
                    frame("android.support.customtabs.ICustomTabsService\$Stub", "onTransact", 180),
                    frame("android.os.Binder", "execTransactInternal", 1505),
                    frame("android.os.Binder", "execTransact", 1444),
                )
        assertEquals(
            "main thread: DiskReadViolation in another process, serving CustomTabsService\$1.warmup:77",
            MainThread.violation("DiskReadViolation", frames),
        )
        assertEquals(
            "main thread: DiskReadViolation in another process",
            MainThread.violation("DiskReadViolation", read + frame("android.os.Binder", "execTransact", 1444)),
        )
    }

    @Test
    fun aReadWithoutTheAppIsNamedPastStrictModeAndByTheLibraryThatMadeIt() {
        val frames =
            read +
                listOf(
                    frame("android.app.ContextImpl", "getCacheDir", 912),
                    frame("com.google.androidbrowserhelper.trusted.splashscreens.SplashImageTransferTask", "run", 60),
                    frame("android.os.Handler", "dispatchMessage", 991),
                    frame("android.os.Looper", "loop", 317),
                )
        assertEquals(
            "main thread: DiskReadViolation at ContextImpl.getCacheDir:912 from SplashImageTransferTask.run:60",
            MainThread.violation("DiskReadViolation", frames),
        )
        assertEquals(
            "main thread: DiskReadViolation at Activity.performCreate:9002",
            MainThread.violation("DiskReadViolation", read + frame("android.app.Activity", "performCreate", 9002)),
        )
        assertEquals(
            "main thread: DiskReadViolation at File.exists:829",
            MainThread.violation("DiskReadViolation", read),
        )
        assertEquals(
            "main thread: NetworkViolation at an unknown place",
            MainThread.violation("NetworkViolation", emptyList()),
        )
    }
}
