package xyz.nntin.myhome.bridge

import org.json.JSONArray
import org.json.JSONObject

object CanonicalJson {
    fun of(value: Any?): String {
        val out = StringBuilder()
        write(out, value)
        return out.toString()
    }

    private fun write(
        out: StringBuilder,
        value: Any?,
    ) {
        when (value) {
            null, JSONObject.NULL -> out.append("null")
            is Boolean -> out.append(value.toString())
            is Int, is Long -> out.append(value.toString())
            is String -> quote(out, value)
            is JSONArray -> {
                out.append('[')
                for (index in 0 until value.length()) {
                    if (index > 0) out.append(',')
                    write(out, value.get(index))
                }
                out.append(']')
            }
            is JSONObject -> {
                out.append('{')
                value.keys().asSequence().sorted().forEachIndexed { index, key ->
                    if (index > 0) out.append(',')
                    quote(out, key)
                    out.append(':')
                    write(out, value.get(key))
                }
                out.append('}')
            }
            else -> throw BridgeFailure("invalid-request", "a signed value holds no such kind of value")
        }
    }

    private fun quote(
        out: StringBuilder,
        text: String,
    ) {
        out.append('"')
        for (character in text) {
            when (character) {
                '"' -> out.append("\\\"")
                '\\' -> out.append("\\\\")
                '\b' -> out.append("\\b")
                '\u000C' -> out.append("\\f")
                '\n' -> out.append("\\n")
                '\r' -> out.append("\\r")
                '\t' -> out.append("\\t")
                else -> if (character < ' ') out.append("\\u%04x".format(character.code)) else out.append(character)
            }
        }
        out.append('"')
    }
}
