package xyz.nntin.myhome.camera

class Timings {
    private val values = ArrayList<Double>()

    val count: Int
        @Synchronized get() = values.size

    @Synchronized
    fun add(ms: Double) {
        if (ms.isFinite() && ms >= 0.0) values.add(ms)
    }

    @Synchronized
    fun clear() = values.clear()

    @Synchronized
    fun percentile(fraction: Double): Double {
        if (values.isEmpty()) return 0.0
        val sorted = values.sorted()
        val index = (fraction * (sorted.size - 1)).toInt().coerceIn(0, sorted.size - 1)
        return sorted[index]
    }
}
