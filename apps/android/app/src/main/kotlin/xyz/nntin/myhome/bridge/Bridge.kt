package xyz.nntin.myhome.bridge

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import xyz.nntin.myhome.camera.Categories
import xyz.nntin.myhome.drafts.Drafts
import xyz.nntin.myhome.vision.LiveDetections
import xyz.nntin.myhome.vision.VisionAnalyses
import java.security.MessageDigest
import java.util.Base64

class BridgeFailure(
    val code: String,
    message: String,
) : Exception(message)

interface BridgeHost {
    fun appInfo(methods: List<String>): JSONObject

    fun prepareCapture(principal: String?): JSONObject

    fun captures(): JSONObject

    fun thermal(): JSONObject

    fun log(): JSONObject

    fun show(categories: List<String>)
}

class Bridge(
    private val host: BridgeHost,
    private val session: Session,
    private val transfers: FileTransfers,
    private val drafts: Drafts,
    private val surfaces: SurfaceBundles,
    private val vision: VisionAnalyses,
    private val live: LiveDetections,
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
            "app.log" -> host.log()
            "measure.echo" -> echo(params)
            "operations.prepare" -> prepare(params)
            "measure.captures" -> host.captures()
            "captures.list" -> drafts.list(session.requirePrincipal())
            "captures.put" -> capturesPut(params)
            "captures.get" -> captured(params, drafts::get)
            "captures.update" -> capturesUpdate(params)
            "captures.read" -> capturesRead(params)
            "captures.freezeUpload" -> capturesFreeze(params)
            "captures.report" -> capturesReport(params)
            "captures.retry" -> captured(params, drafts::retry)
            "captures.acknowledge" -> capturesAcknowledge(params)
            "captures.discard" -> captured(params, drafts::discard)
            "device.thermal" -> host.thermal()
            "surfaces.prepare" -> surfacesPrepare(params)
            "surfaces.current" -> surfaces.state()
            "session.challenge" -> session.challenge()
            "session.bind" -> sessionBind(params)
            "session.clear" -> session.clear()
            "files.begin" -> filesBegin(params)
            "files.append" -> filesAppend(params)
            "files.commit" -> filesCommit(params)
            "files.read" -> filesRead(params)
            "files.release" -> filesRelease(params)
            "vision.analyze" -> captured(params, vision::analyze)
            "vision.show" -> show(params)
            "vision.detect" -> live.detect(only(params, "jpeg") as? String ?: invalid("jpeg is no text"))
            "vision.release" -> visionRelease(params)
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

    private fun exactly(
        params: JSONObject,
        vararg keys: String,
    ) {
        if (params.keys().asSequence().toSet() != keys.toSet()) invalid("params holds exactly ${keys.sorted()}")
    }

    private fun whole(
        params: JSONObject,
        key: String,
    ): Long =
        when (val value = params.opt(key)) {
            is Int -> value.toLong()
            is Long -> value
            else -> invalid("$key is no whole number")
        }

    private fun handleOf(params: JSONObject): String {
        val handle = params.opt("handle") as? String
        if (handle == null || !UUID.matches(handle)) invalid("handle is no UUID")
        return handle
    }

    private fun filesBegin(params: JSONObject): JSONObject {
        exactly(params, "size", "sha256")
        val sha256 = params.opt("sha256") as? String ?: invalid("sha256 is no text")
        val size = whole(params, "size")
        val handle = transfers.begin(session.requirePrincipal(), size, sha256)
        return JSONObject().put("handle", handle)
    }

    private fun filesAppend(params: JSONObject): JSONObject {
        exactly(params, "handle", "offset", "data")
        val data = params.opt("data") as? String ?: invalid("data is no text")
        val bytes =
            try {
                Base64.getDecoder().decode(data)
            } catch (_: IllegalArgumentException) {
                invalid("data is no base64")
            }
        val handle = handleOf(params)
        val offset = whole(params, "offset")
        return JSONObject().put("received", transfers.append(session.requirePrincipal(), handle, offset, bytes))
    }

    private fun captureOf(
        params: JSONObject,
        vararg keys: String,
    ): String {
        exactly(params, *keys)
        val captureId = params.opt("captureId") as? String
        if (captureId == null || !UUID.matches(captureId)) invalid("captureId is no UUID")
        return captureId
    }

    private fun captured(
        params: JSONObject,
        run: (String, String) -> JSONObject,
    ): JSONObject {
        val captureId = captureOf(params, "captureId")
        return run(session.requirePrincipal(), captureId)
    }

    private fun objectOf(
        params: JSONObject,
        key: String,
    ): JSONObject = params.opt(key) as? JSONObject ?: invalid("$key is no object")

    private fun textOf(
        params: JSONObject,
        key: String,
    ): String = params.opt(key) as? String ?: invalid("$key is no text")

    private fun capturesPut(params: JSONObject): JSONObject {
        val captureId = captureOf(params, "captureId", "handle", "meta")
        val handle = handleOf(params)
        val meta = objectOf(params, "meta")
        return drafts.put(session.requirePrincipal(), captureId, handle, meta)
    }

    private fun capturesUpdate(params: JSONObject): JSONObject {
        val captureId = captureOf(params, "captureId", "meta")
        val meta = objectOf(params, "meta")
        return drafts.update(session.requirePrincipal(), captureId, meta)
    }

    private fun capturesRead(params: JSONObject): JSONObject {
        val captureId = captureOf(params, "captureId", "file", "offset", "length")
        val file = textOf(params, "file")
        if (file != "original" && file != "prepared") invalid("file is original or prepared")
        val offset = whole(params, "offset")
        val length = whole(params, "length").coerceIn(0, Int.MAX_VALUE.toLong()).toInt()
        val bytes = drafts.read(session.requirePrincipal(), captureId, file == "prepared", offset, length)
        return JSONObject().put("offset", offset).put("data", Base64.getEncoder().encodeToString(bytes))
    }

    private fun capturesFreeze(params: JSONObject): JSONObject {
        val captureId = captureOf(params, "captureId", "handle", "meta")
        val handle = handleOf(params)
        val meta = textOf(params, "meta")
        return drafts.freeze(session.requirePrincipal(), captureId, handle, meta)
    }

    private fun capturesReport(params: JSONObject): JSONObject {
        val captureId = captureOf(params, "captureId", "outcome")
        val outcome = textOf(params, "outcome")
        return drafts.report(session.requirePrincipal(), captureId, outcome)
    }

    private fun capturesAcknowledge(params: JSONObject): JSONObject {
        val captureId = captureOf(params, "captureId", "receipt")
        val receipt = objectOf(params, "receipt")
        return drafts.acknowledge(session.requirePrincipal(), captureId, receipt)
    }

    private fun surfacesPrepare(params: JSONObject): JSONObject {
        exactly(params, "manifest", "files")
        val manifest = objectOf(params, "manifest")
        val handles = objectOf(params, "files")
        val principal = session.requirePrincipal()
        val state =
            surfaces.install(manifest) { name ->
                val handle = handles.opt(name) as? String
                if (handle == null || !UUID.matches(handle)) invalid("$name has no handle")
                transfers.bytes(principal, handle, SurfaceBundles.MAX_BYTES)
            }
        handles.keys().forEach { name -> released(principal, handles.opt(name) as? String) }
        return state
    }

    private fun released(
        principal: String,
        handle: String?,
    ) {
        if (handle == null || !UUID.matches(handle)) return
        try {
            transfers.release(principal, handle)
        } catch (_: BridgeFailure) {
            return
        }
    }

    private fun sessionBind(params: JSONObject): JSONObject {
        val context = only(params, "context") as? JSONObject ?: invalid("context is no object")
        return session.bind(context)
    }

    private fun filesCommit(params: JSONObject): JSONObject {
        exactly(params, "handle")
        val handle = handleOf(params)
        return JSONObject().put("size", transfers.commit(session.requirePrincipal(), handle))
    }

    private fun filesRelease(params: JSONObject): JSONObject {
        exactly(params, "handle")
        val handle = handleOf(params)
        transfers.release(session.requirePrincipal(), handle)
        return JSONObject()
    }

    private fun filesRead(params: JSONObject): JSONObject {
        exactly(params, "handle", "offset", "length")
        val handle = handleOf(params)
        val offset = whole(params, "offset")
        val length = whole(params, "length").coerceIn(0, Int.MAX_VALUE.toLong()).toInt()
        val bytes = transfers.read(session.requirePrincipal(), handle, offset, length)
        return JSONObject().put("offset", offset).put("data", Base64.getEncoder().encodeToString(bytes))
    }

    private fun echo(params: JSONObject): JSONObject {
        val payload = only(params, "payload") as? String ?: invalid("payload is no text")
        val digest = MessageDigest.getInstance("SHA-256").digest(payload.toByteArray(Charsets.UTF_8))
        return JSONObject().put("length", payload.length).put("sha256", hex(digest))
    }

    private fun show(params: JSONObject): JSONObject {
        val listed = only(params, "show") as? JSONArray ?: invalid("show is a list")
        val categories = (0 until listed.length()).map { listed.opt(it) as? String ?: invalid("show lists names") }
        if (categories.any { it !in Categories.ALL } || categories.toSet().size != categories.size) {
            invalid("show lists each of ${Categories.ALL} at most once")
        }
        host.show(categories)
        return JSONObject().put("show", JSONArray(categories))
    }

    private fun visionRelease(params: JSONObject): JSONObject {
        exactly(params)
        return live.release()
    }

    private fun prepare(params: JSONObject): JSONObject {
        if (only(params, "kind") != "capture") invalid("kind is capture")
        return host.prepareCapture(session.principal())
    }

    companion object {
        const val PROTOCOL = 1
        const val MAX_ENVELOPE_CHARS = 160 * 1024
        const val HELLO = "{\"protocol\":1,\"event\":\"hello\"}"
        val METHODS =
            listOf(
                "app.info",
                "app.log",
                "measure.echo",
                "operations.prepare",
                "captures.list",
                "measure.captures",
                "captures.put",
                "captures.get",
                "captures.update",
                "captures.read",
                "captures.freezeUpload",
                "captures.report",
                "captures.retry",
                "captures.acknowledge",
                "captures.discard",
                "device.thermal",
                "surfaces.prepare",
                "surfaces.current",
                "session.challenge",
                "session.bind",
                "session.clear",
                "files.begin",
                "files.append",
                "files.commit",
                "files.read",
                "files.release",
                "vision.analyze",
                "vision.show",
                "vision.detect",
                "vision.release",
            )
        private val REQUEST_KEYS = setOf("protocol", "id", "pageInstanceId", "method", "params")
        private val UUID = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")

        fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }
    }
}
