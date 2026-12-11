package xyz.nntin.myhome.bridge

import org.json.JSONArray
import org.json.JSONObject

object CanonicalJson {
    private const val LAST_ARRAY_INDEX = 4_294_967_294L
    private val ARRAY_INDEX = Regex("0|[1-9][0-9]{0,9}")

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
            is JSONArray -> writeList(out, value)
            is JSONObject -> writeObject(out, value)
            else -> throw BridgeFailure("invalid-request", "a signed value holds no such kind of value")
        }
    }

    private fun writeList(
        out: StringBuilder,
        list: JSONArray,
    ) {
        out.append('[')
        for (index in 0 until list.length()) {
            if (index > 0) out.append(',')
            write(out, list.get(index))
        }
        out.append(']')
    }

    private fun writeObject(
        out: StringBuilder,
        value: JSONObject,
    ) {
        out.append('{')
        javaScriptOrder(value.keys().asSequence().toList()).forEachIndexed { index, key ->
            if (index > 0) out.append(',')
            quote(out, key)
            out.append(':')
            write(out, value.get(key))
        }
        out.append('}')
    }

    private fun arrayIndex(key: String): Long? =
        if (ARRAY_INDEX.matches(key)) key.toLong().takeIf { it <= LAST_ARRAY_INDEX } else null

    private fun javaScriptOrder(keys: List<String>): List<String> {
        val (indices, names) = keys.partition { arrayIndex(it) != null }
        return indices.sortedBy { arrayIndex(it) } + names.sorted()
    }

    private fun quote(
        out: StringBuilder,
        text: String,
    ) {
        out.append('"')
        var index = 0
        while (index < text.length) {
            val character = text[index]
            val paired = character.isHighSurrogate() && index + 1 < text.length && text[index + 1].isLowSurrogate()
            if (paired) {
                out.append(character).append(text[index + 1])
                index += 2
                continue
            }
            when (character) {
                '"' -> out.append("\\\"")
                '\\' -> out.append("\\\\")
                '\b' -> out.append("\\b")
                '\u000C' -> out.append("\\f")
                '\n' -> out.append("\\n")
                '\r' -> out.append("\\r")
                '\t' -> out.append("\\t")
                else -> escaped(out, character)
            }
            index++
        }
        out.append('"')
    }

    private fun escaped(
        out: StringBuilder,
        character: Char,
    ) {
        if (character < ' ' || character.isSurrogate()) {
            out.append("\\u%04x".format(character.code))
        } else {
            out.append(character)
        }
    }
}
