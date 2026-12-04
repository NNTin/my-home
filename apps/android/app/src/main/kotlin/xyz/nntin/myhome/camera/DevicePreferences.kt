package xyz.nntin.myhome.camera

import android.content.Context

class DevicePreferences(
    context: Context,
) {
    private val stored = context.getSharedPreferences(NAME, Context.MODE_PRIVATE)

    var objects: Boolean
        get() = stored.getBoolean(OBJECTS, false)
        set(value) {
            stored.edit().putBoolean(OBJECTS, value).apply()
        }

    companion object {
        private const val NAME = "device"
        private const val OBJECTS = "objects"
    }
}
