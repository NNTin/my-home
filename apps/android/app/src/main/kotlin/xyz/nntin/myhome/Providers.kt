package xyz.nntin.myhome

object Providers {
    const val CHROME = "com.android.chrome"

    data class Choice(
        val provider: String?,
        val trusted: Boolean,
        val why: String,
    )

    fun choose(
        picked: String?,
        pickedTrusted: Boolean,
        chromeTrusted: Boolean,
    ): Choice =
        when {
            chromeTrusted && picked == CHROME -> Choice(CHROME, true, "Chrome is the default browser")
            chromeTrusted -> Choice(CHROME, true, "Chrome, though the default browser is ${picked ?: "none"}")
            picked == null -> Choice(null, false, "no browser offers a custom tab")
            else -> Choice(picked, pickedTrusted, "the default browser: Chrome offers no trusted web activity here")
        }
}
