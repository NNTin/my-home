package xyz.nntin.myhome.camera

import org.json.JSONException
import org.json.JSONObject
import xyz.nntin.myhome.bridge.BridgeFailure

interface CameraControls {
    fun capabilities(done: (JSONObject?, BridgeFailure?) -> Unit)

    fun capture(done: (BridgeFailure?) -> Unit)

    fun zoom(fraction: Double)

    fun torch(on: Boolean)

    fun streamStart(done: (BridgeFailure?) -> Unit)

    fun streamStop()

    fun names(mode: String)

    fun close()
}

class SurfaceProtocol(
    private val camera: CameraControls,
    private val reply: (String) -> Unit,
) {
    fun receive(text: String) {
        if (text.length > MAX_MESSAGE_CHARS) return
        val message =
            try {
                JSONObject(text)
            } catch (_: JSONException) {
                return
            }
        val id = message.opt("id") as? Int ?: return
        if (id < 1) return
        try {
            answer(id, message)
        } catch (failure: BridgeFailure) {
            refuse(id, failure)
        }
    }

    private fun answer(
        id: Int,
        message: JSONObject,
    ) {
        if (message.keys().asSequence().toSet() != KEYS) invalid("a message has exactly ${KEYS.sorted()}")
        if (message.opt("surface") != PROTOCOL) throw BridgeFailure("unsupported", "this camera speaks protocol 1")
        val params = message.opt("params") as? JSONObject ?: invalid("params is no object")
        when (message.opt("method")) {
            "camera.capabilities" -> exactly(params).let { asked(id) }
            "camera.capture" -> exactly(params).let { camera.capture { failure -> finished(id, failure) } }
            "camera.zoom" -> accept(id, zoomed(params))
            "camera.torch" -> accept(id, lit(params))
            "camera.close" -> accept(id, exactly(params).let { closed() })
            "vision.stream.start" -> exactly(params).let { camera.streamStart { failure -> finished(id, failure) } }
            "vision.stream.stop" -> accept(id, exactly(params).let { stopped() })
            "vision.names" -> accept(id, named(params))
            else -> throw BridgeFailure("unsupported", "this camera has no such method")
        }
    }

    private fun asked(id: Int) = camera.capabilities { has, failure -> known(id, has, failure) }

    private fun known(
        id: Int,
        has: JSONObject?,
        failure: BridgeFailure?,
    ) {
        if (has != null) accept(id, has) else refuse(id, failure ?: BridgeFailure("camera-unavailable", "no camera"))
    }

    private fun finished(
        id: Int,
        failure: BridgeFailure?,
    ) {
        if (failure == null) accept(id, JSONObject()) else refuse(id, failure)
    }

    private fun zoomed(params: JSONObject): JSONObject {
        exactly(params, "fraction")
        val fraction = (params.opt("fraction") as? Number)?.toDouble() ?: invalid("fraction is no number")
        if (!fraction.isFinite() || fraction < 0.0 || fraction > 1.0) invalid("fraction is 0 to 1")
        camera.zoom(fraction)
        return JSONObject()
    }

    private fun lit(params: JSONObject): JSONObject {
        exactly(params, "on")
        val on = params.opt("on") as? Boolean ?: invalid("on is true or false")
        camera.torch(on)
        return JSONObject()
    }

    fun event(
        name: String,
        data: JSONObject,
    ) {
        val message = JSONObject().put("surface", PROTOCOL).put("event", name)
        reply(message.put("data", data).toString())
    }

    private fun named(params: JSONObject): JSONObject {
        exactly(params, "names")
        val mode = params.opt("names") as? String ?: invalid("names is no text")
        if (mode !in Names.ALL) invalid("names is one of ${Names.ALL}")
        camera.names(mode)
        return JSONObject()
    }

    private fun stopped(): JSONObject {
        camera.streamStop()
        return JSONObject()
    }

    private fun closed(): JSONObject {
        camera.close()
        return JSONObject()
    }

    private fun exactly(
        params: JSONObject,
        vararg keys: String,
    ) {
        if (params.keys().asSequence().toSet() != keys.toSet()) invalid("params holds exactly ${keys.sorted()}")
    }

    private fun accept(
        id: Int,
        result: JSONObject,
    ) {
        val answer = JSONObject().put("id", id).put("ok", true)
        reply(answer.put("result", result).toString())
    }

    private fun refuse(
        id: Int,
        failure: BridgeFailure,
    ) {
        val error = JSONObject().put("code", failure.code)
        val answer = JSONObject().put("id", id).put("ok", false)
        reply(answer.put("error", error).toString())
    }

    private fun invalid(message: String): Nothing = throw BridgeFailure("invalid-request", message)

    companion object {
        const val PROTOCOL = 1
        const val MAX_MESSAGE_CHARS = 4096
        private val KEYS = setOf("surface", "id", "method", "params")
    }
}
