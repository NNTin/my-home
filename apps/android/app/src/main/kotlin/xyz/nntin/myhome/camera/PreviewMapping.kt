package xyz.nntin.myhome.camera

object PreviewMapping {
    fun upright(
        width: Int,
        height: Int,
        rotationDegrees: Int,
    ): Pair<Int, Int> = if (rotationDegrees % 180 == 0) Pair(width, height) else Pair(height, width)

    fun fractions(
        box: IntArray,
        imageWidth: Int,
        imageHeight: Int,
        viewWidth: Int,
        viewHeight: Int,
    ): DoubleArray? {
        if (box.size != 4 || imageWidth <= 0 || imageHeight <= 0 || viewWidth <= 0 || viewHeight <= 0) return null
        val scale = maxOf(viewWidth.toDouble() / imageWidth, viewHeight.toDouble() / imageHeight)
        val dx = (viewWidth - imageWidth * scale) / 2
        val dy = (viewHeight - imageHeight * scale) / 2
        val left = clamp((box[0] * scale + dx) / viewWidth)
        val top = clamp((box[1] * scale + dy) / viewHeight)
        val right = clamp((box[2] * scale + dx) / viewWidth)
        val bottom = clamp((box[3] * scale + dy) / viewHeight)
        if (right <= left || bottom <= top) return null
        return doubleArrayOf(left, top, right, bottom)
    }

    private fun clamp(value: Double): Double = Math.round(value.coerceIn(0.0, 1.0) * 10_000) / 10_000.0
}
