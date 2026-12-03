package xyz.nntin.myhome.bridge

import java.math.BigInteger
import java.security.MessageDigest
import java.util.Base64

object Ed25519 {
    const val KEY_BYTES = 32
    const val SIGNATURE_BYTES = 64
    private val TWO = BigInteger.valueOf(2)
    private val P = TWO.pow(255) - BigInteger.valueOf(19)
    private val L = TWO.pow(252) + BigInteger("27742317777372353535851937790883648493")
    private val D = (-BigInteger.valueOf(121665) * BigInteger.valueOf(121666).modInverse(P)).mod(P)
    private val ROOT_OF_MINUS_ONE = TWO.modPow((P - BigInteger.ONE) / BigInteger.valueOf(4), P)
    private val SPKI_PREFIX = byteArrayOf(0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00)
    private val NEUTRAL = Point(BigInteger.ZERO, BigInteger.ONE)
    private val BASE =
        requireNotNull(pointOf(byteArrayOf(0x58) + ByteArray(KEY_BYTES - 1) { 0x66 })) { "the base point decodes" }

    private data class Point(
        val x: BigInteger,
        val y: BigInteger,
    )

    fun publicKeyOfSpki(base64: String): ByteArray? {
        val der =
            try {
                Base64.getDecoder().decode(base64)
            } catch (_: IllegalArgumentException) {
                return null
            }
        if (der.size != SPKI_PREFIX.size + KEY_BYTES) return null
        if (!der.copyOfRange(0, SPKI_PREFIX.size).contentEquals(SPKI_PREFIX)) return null
        val key = der.copyOfRange(SPKI_PREFIX.size, der.size)
        return key.takeIf { pointOf(it) != null }
    }

    fun verifies(
        publicKey: ByteArray,
        message: ByteArray,
        signature: ByteArray,
    ): Boolean {
        if (publicKey.size != KEY_BYTES || signature.size != SIGNATURE_BYTES) return false
        val key = pointOf(publicKey) ?: return false
        val encodedR = signature.copyOfRange(0, KEY_BYTES)
        val r = pointOf(encodedR) ?: return false
        val s = littleEndian(signature.copyOfRange(KEY_BYTES, SIGNATURE_BYTES))
        if (s >= L) return false
        val digest = MessageDigest.getInstance("SHA-512")
        digest.update(encodedR)
        digest.update(publicKey)
        val k = littleEndian(digest.digest(message)).mod(L)
        return times(s, BASE) == plus(r, times(k, key))
    }

    private fun littleEndian(bytes: ByteArray): BigInteger = BigInteger(1, bytes.reversedArray())

    private fun pointOf(encoded: ByteArray): Point? {
        if (encoded.size != KEY_BYTES) return null
        val bytes = encoded.copyOf()
        val odd = (bytes[KEY_BYTES - 1].toInt() and 0x80) != 0
        bytes[KEY_BYTES - 1] = (bytes[KEY_BYTES - 1].toInt() and 0x7f).toByte()
        val y = littleEndian(bytes)
        if (y >= P) return null
        val u = (y * y - BigInteger.ONE).mod(P)
        val v = (D * y * y + BigInteger.ONE).mod(P)
        val x = rootOf(u, v) ?: return null
        if (x.signum() == 0 && odd) return null
        return Point(if (x.testBit(0) == odd) x else P - x, y)
    }

    private fun rootOf(
        u: BigInteger,
        v: BigInteger,
    ): BigInteger? {
        val candidate = (u * v.modInverse(P)).modPow((P + BigInteger.valueOf(3)) / BigInteger.valueOf(8), P)
        val squared = (v * candidate * candidate).mod(P)
        return when (squared) {
            u -> candidate
            (P - u).mod(P) -> (candidate * ROOT_OF_MINUS_ONE).mod(P)
            else -> null
        }
    }

    private fun plus(
        a: Point,
        b: Point,
    ): Point {
        val cross = (D * a.x * b.x * a.y * b.y).mod(P)
        val x = (a.x * b.y + b.x * a.y) * (BigInteger.ONE + cross).modInverse(P)
        val y = (a.y * b.y + a.x * b.x) * (BigInteger.ONE - cross).mod(P).modInverse(P)
        return Point(x.mod(P), y.mod(P))
    }

    private fun times(
        scalar: BigInteger,
        point: Point,
    ): Point {
        var sum = NEUTRAL
        for (bit in scalar.bitLength() - 1 downTo 0) {
            sum = plus(sum, sum)
            if (scalar.testBit(bit)) sum = plus(sum, point)
        }
        return sum
    }
}
