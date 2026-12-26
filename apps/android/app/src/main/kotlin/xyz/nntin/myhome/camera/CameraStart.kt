package xyz.nntin.myhome.camera

class CameraStart(
    private var granted: Boolean,
    private val steps: Steps,
) {
    interface Steps {
        fun warmCamera()

        fun askPermission()

        fun bindCamera()

        fun showSurface()

        fun closeUnopened()

        fun refusePermission()
    }

    private var operation = false
    private var provider = false
    private var bound = false
    private var surfaced = false

    fun begin() {
        if (granted) steps.warmCamera()
    }

    fun prepared(valid: Boolean) {
        if (!valid) {
            steps.closeUnopened()
            return
        }
        operation = true
        if (granted) {
            bindWhenReady()
        } else {
            steps.askPermission()
            surface()
        }
    }

    fun provider() {
        provider = true
        bindWhenReady()
    }

    fun permission(given: Boolean) {
        if (!given) {
            steps.refusePermission()
            return
        }
        granted = true
        steps.warmCamera()
    }

    private fun bindWhenReady() {
        if (!operation || !provider || !granted || bound) return
        bound = true
        steps.bindCamera()
        surface()
    }

    private fun surface() {
        if (surfaced) return
        surfaced = true
        steps.showSurface()
    }
}
