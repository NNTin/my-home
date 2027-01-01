package xyz.nntin.myhome.camera

import org.junit.Assert.assertNull
import org.junit.Test
import java.util.concurrent.Executor

class VisionMeterTest {
    @Test
    fun aMeterIsMadeAndClosedWithoutMakingAnMlKitClient() {
        val meter = VisionMeter(Executor(Runnable::run)) { }
        meter.use(Names.WORDS)
        meter.limit(StreamPolicy.INTERVAL_MS * 2)
        meter.pause()
        meter.resume()
        assertNull(meter.measured(null))
        meter.close()
    }
}
