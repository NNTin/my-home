package xyz.nntin.myhome.bridge

import org.json.JSONException
import org.json.JSONObject
import java.util.Base64

class Session(
    private val environment: String,
    private val keys: Map<String, ByteArray>,
    private val nowMs: () -> Long,
    private val newNonce: () -> String,
) {
    private var challenge: Pair<String, Long>? = null
    private var bound: Pair<String, Long>? = null

    @Synchronized
    fun challenge(): JSONObject {
        val nonce = newNonce()
        challenge = nonce to nowMs()
        return JSONObject().put("nonce", nonce).put("expiresInMs", CHALLENGE_MS)
    }

    @Synchronized
    fun bind(context: JSONObject): JSONObject {
        val keyId = context.opt("keyId") as? String
        val signature = context.opt("signature") as? String
        if (keyId == null || signature == null) {
            throw BridgeFailure("unsupported", "the context is not signed: this site cannot bind the app yet")
        }
        val key = keys[keyId] ?: throw BridgeFailure("not-authorized", notAccepted(keyId))
        if (!verified(context, signature, key)) {
            throw BridgeFailure("not-authorized", "the context's signature does not verify")
        }
        if (context.opt("environment") != environment) {
            throw BridgeFailure("not-authorized", "the context is another environment's")
        }
        val issued = challenge
        if (issued == null || context.opt("nonce") != issued.first) {
            throw BridgeFailure("not-authorized", "the context answers no challenge of this app")
        }
        val now = nowMs()
        if (now < issued.second || now - issued.second > CHALLENGE_MS) {
            challenge = null
            throw BridgeFailure("expired-operation", "the challenge has expired: ask for a new one")
        }
        val principal = (context.opt("principalId") as? String)?.takeIf { it.isNotEmpty() }
        val lifetime = context.opt("lifetimeSeconds") as? Int
        if (principal == null || lifetime == null || lifetime !in 1..MAX_LIFETIME_SECONDS) {
            throw BridgeFailure("invalid-request", "the context names no principal or lifetime")
        }
        challenge = null
        bound = principal to now + lifetime * 1000L
        return JSONObject().put("bound", true).put("expiresInMs", lifetime * 1000L)
    }

    @Synchronized
    fun clear(): JSONObject {
        challenge = null
        bound = null
        return JSONObject().put("bound", false)
    }

    @Synchronized
    fun principal(): String? {
        val held = bound ?: return null
        if (nowMs() >= held.second) {
            bound = null
            return null
        }
        return held.first
    }

    fun requirePrincipal(): String = principal() ?: throw BridgeFailure("not-authorized", "bind a signed context first")

    private fun notAccepted(keyId: String): String {
        val named = keyId.filter { it.isLetterOrDigit() || it == '-' }.take(MAX_KEY_ID)
        val accepted = if (keys.isEmpty()) "no key" else keys.keys.sorted().joinToString(", ")
        return "this app does not accept the context's key \"$named\": it accepts $accepted".take(MAX_MESSAGE)
    }

    private fun verified(
        context: JSONObject,
        signature: String,
        key: ByteArray,
    ): Boolean =
        try {
            val unsigned = JSONObject(context.toString())
            unsigned.remove("signature")
            val message = CanonicalJson.of(unsigned).toByteArray(Charsets.UTF_8)
            Ed25519.verifies(key, message, Base64.getDecoder().decode(signature))
        } catch (_: IllegalArgumentException) {
            false
        } catch (_: JSONException) {
            false
        }

    companion object {
        const val CHALLENGE_MS = 60_000L
        const val MAX_LIFETIME_SECONDS = 300

        const val MAX_KEY_ID = 64
        const val MAX_MESSAGE = 200

        fun keysOf(json: String): Map<String, ByteArray> {
            val listed =
                try {
                    JSONObject(json)
                } catch (_: JSONException) {
                    return emptyMap()
                }
            val keys = LinkedHashMap<String, ByteArray>()
            for (keyId in listed.keys()) {
                val key = (listed.opt(keyId) as? String)?.let(Ed25519::publicKeyOfSpki) ?: continue
                keys[keyId] = key
            }
            return keys
        }
    }
}
