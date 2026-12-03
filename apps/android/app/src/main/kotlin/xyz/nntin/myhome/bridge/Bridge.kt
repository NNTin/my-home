package xyz.nntin.myhome.bridge

import org.json.JSONException
import org.json.JSONObject
import java.security.MessageDigest

class BridgeFailure(
    val code: String,
    message: String,
) : Exception(message)

interface BridgeHost {
    fun appInfo(methods: List<String>): JSONObject

    fun prepareCapture(): JSONObject

    fun captures(): JSONObject

    fun thermal(): JSONObject
}

class Bridge(
    private val host: BridgeHost,
) {
    fun answer(text: String): String? {
        if (text.length > MAX_ENVELOPE_CHARS) return null
        val request =
            try {
                JSONObject(text)
            } catch (_: JSONException) {
                return null
            }
        val id = request.opt("id") as? String ?: return null
        if (!UUID.matches(id)) return null
        return try {
            response(id).put("ok", true).put("result", result(request)).toString()
        } catch (failure: BridgeFailure) {
            val error = JSONObject().put("code", failure.code).put("message", failure.message ?: "")
            response(id).put("ok", false).put("error", error).toString()
        }
    }

    private fun invalid(message: String): Nothing = throw BridgeFailure("invalid-request", message)

    private fun response(id: String) = JSONObject().put("protocol", PROTOCOL).put("id", id)

    private fun result(request: JSONObject): JSONObject {
        val keys = request.keys().asSequence().toSet()
        if (keys != REQUEST_KEYS) invalid("a request has exactly ${REQUEST_KEYS.sorted()}")
        if (request.opt("protocol") != PROTOCOL) throw BridgeFailure("unsupported", "this app speaks protocol 1")
        val page = request.opt("pageInstanceId") as? String
        if (page == null || !UUID.matches(page)) invalid("pageInstanceId is no UUID")
        val method = request.opt("method") as? String ?: invalid("method is no text")
        val params = request.opt("params") as? JSONObject ?: invalid("params is no object")
        return when (method) {
            "app.info" -> host.appInfo(METHODS)
            "measure.echo" -> echo(params)
            "operations.prepare" -> prepare(params)
            "captures.list" -> host.captures()
            "device.thermal" -> host.thermal()
            else -> throw BridgeFailure("unsupported", "this app has no such method")
        }
    }

    private fun only(
        params: JSONObject,
        key: String,
    ): Any {
        if (params.length() != 1 || !params.has(key)) invalid("params holds exactly $key")
        return params.get(key)
    }

    private fun echo(params: JSONObject): JSONObject {
        val payload = only(params, "payload") as? String ?: invalid("payload is no text")
        val digest = MessageDigest.getInstance("SHA-256").digest(payload.toByteArray(Charsets.UTF_8))
        return JSONObject().put("length", payload.length).put("sha256", hex(digest))
    }

    private fun prepare(params: JSONObject): JSONObject {
        if (only(params, "kind") != "capture") invalid("kind is capture")
        return host.prepareCapture()
    }

    companion object {
        const val PROTOCOL = 1
        const val MAX_ENVELOPE_CHARS = 160 * 1024
        const val HELLO = "{\"protocol\":1,\"event\":\"hello\"}"
        val METHODS = listOf("app.info", "measure.echo", "operations.prepare", "captures.list", "device.thermal")
        private val REQUEST_KEYS = setOf("protocol", "id", "pageInstanceId", "method", "params")
        private val UUID = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")

        fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }
    }
}
