package xyz.nntin.myhome.bridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.KeyPairGenerator
import java.security.Signature
import java.util.Base64

class Ed25519Test {
    private fun bytes(hex: String) = ByteArray(hex.length / 2) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() }

    private val vectors =
        listOf(
            Triple(
                "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
                "",
                "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155" +
                    "5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
            ),
            Triple(
                "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c",
                "72",
                "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da" +
                    "085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00",
            ),
            Triple(
                "fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025",
                "af82",
                "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac" +
                    "18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a",
            ),
        )

    @Test
    fun theVectorsOfTheStandardVerify() {
        for ((key, message, signature) in vectors) {
            assertTrue(Ed25519.verifies(bytes(key), bytes(message), bytes(signature)))
        }
    }

    @Test
    fun anotherMessageKeyOrSignatureDoesNot() {
        val (key, message, signature) = vectors[1]
        assertFalse(Ed25519.verifies(bytes(key), bytes(message + "00"), bytes(signature)))
        assertFalse(Ed25519.verifies(bytes(vectors[0].first), bytes(message), bytes(signature)))
        val flipped = bytes(signature).also { it[40] = (it[40].toInt() xor 1).toByte() }
        assertFalse(Ed25519.verifies(bytes(key), bytes(message), flipped))
        assertFalse(Ed25519.verifies(bytes(key), bytes(message), bytes(signature).copyOf(63)))
        assertFalse(Ed25519.verifies(bytes(key).copyOf(31), bytes(message), bytes(signature)))
        val highS = bytes(signature).also { it[63] = 0x7f }
        assertFalse(Ed25519.verifies(bytes(key), bytes(message), highS))
    }

    @Test
    fun whatTheJdkSignsVerifiesAndItsKeysAreRead() {
        val generator = KeyPairGenerator.getInstance("Ed25519")
        repeat(8) { round ->
            val pair = generator.generateKeyPair()
            val message = ByteArray(round * 37) { (it * 31 + round).toByte() }
            val signer = Signature.getInstance("Ed25519")
            signer.initSign(pair.private)
            signer.update(message)
            val signature = signer.sign()
            val key = Ed25519.publicKeyOfSpki(Base64.getEncoder().encodeToString(pair.public.encoded))
            assertEquals(Ed25519.KEY_BYTES, key?.size)
            assertTrue(Ed25519.verifies(requireNotNull(key), message, signature))
            assertFalse(Ed25519.verifies(key, message + byteArrayOf(1), signature))
        }
    }

    @Test
    fun onlyAnEd25519PublicKeyIsRead() {
        assertNull(Ed25519.publicKeyOfSpki("not base64 !"))
        assertNull(Ed25519.publicKeyOfSpki("AAAA"))
        val pkcs8 = "MC4CAQAwBQYDK2VwBCIEI" + "A".repeat(42) + "="
        assertNull(Ed25519.publicKeyOfSpki(pkcs8))
        val raw = Base64.getEncoder().encodeToString(bytes(vectors[0].first))
        assertNull(Ed25519.publicKeyOfSpki(raw))
    }
}
