package xyz.nntin.myhome.camera

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import java.io.File
import java.io.FileOutputStream

object JpegNormalizer {
    private const val QUALITY = 95

    fun upright(file: File): Pair<Int, Int>? {
        val degrees = rotationOf(file)
        val decoded = BitmapFactory.decodeFile(file.path) ?: return null
        val turned = if (degrees == 0) decoded else turned(decoded, degrees)
        val written = File(file.parentFile, "${file.name}.upright")
        FileOutputStream(written).use { out ->
            turned.compress(Bitmap.CompressFormat.JPEG, QUALITY, out)
            out.fd.sync()
        }
        val size = turned.width to turned.height
        if (turned !== decoded) decoded.recycle()
        turned.recycle()
        if (!written.renameTo(file)) {
            written.delete()
            return null
        }
        return size
    }

    private fun turned(
        bitmap: Bitmap,
        degrees: Int,
    ): Bitmap {
        val matrix = Matrix().apply { postRotate(degrees.toFloat()) }
        return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    }

    private fun rotationOf(file: File): Int {
        val exif = ExifInterface(file.path)
        return when (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90
            ExifInterface.ORIENTATION_ROTATE_180 -> 180
            ExifInterface.ORIENTATION_ROTATE_270 -> 270
            else -> 0
        }
    }
}
