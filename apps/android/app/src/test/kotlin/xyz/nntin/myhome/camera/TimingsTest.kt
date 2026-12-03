package xyz.nntin.myhome.camera

import org.junit.Assert.assertEquals
import org.junit.Test

class TimingsTest {
    @Test
    fun noTimingIsZero() {
        assertEquals(0.0, Timings().percentile(0.5), 0.0)
    }

    @Test
    fun theMedianAndThe95thPercentileAreValuesThatWereMeasured() {
        val timings = Timings()
        for (ms in 1..100) timings.add(ms.toDouble())
        timings.add(Double.NaN)
        timings.add(-1.0)
        assertEquals(100, timings.count)
        assertEquals(50.0, timings.percentile(0.5), 0.0)
        assertEquals(95.0, timings.percentile(0.95), 0.0)
    }
}
