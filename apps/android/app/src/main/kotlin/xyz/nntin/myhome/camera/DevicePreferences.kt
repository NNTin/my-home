package xyz.nntin.myhome.camera

import android.content.Context

class DevicePreferences(
    context: Context,
) {
    private val stored = context.getSharedPreferences(NAME, Context.MODE_PRIVATE).also { it.contains(OBJECTS) }

    var objects: Boolean
        get() = stored.getBoolean(OBJECTS, false)
        set(value) {
            stored.edit().putBoolean(OBJECTS, value).apply()
        }

    var names: String
        get() = stored.getString(NAMES, Names.DEFAULT)?.takeIf { it in Names.ALL } ?: Names.DEFAULT
        set(value) {
            stored.edit().putString(NAMES, value).apply()
        }

    var show: List<String>
        get() = Categories.parse(stored.getString(SHOW, null)) ?: Categories.DEFAULT
        set(value) {
            stored.edit().putString(SHOW, value.joinToString(",")).apply()
        }

    companion object {
        private const val NAME = "device"
        private const val OBJECTS = "objects"
        private const val NAMES = "names"
        private const val SHOW = "show"
    }
}
