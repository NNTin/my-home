package xyz.nntin.myhome

import org.junit.Assert.assertEquals
import org.junit.Test

class ProvidersTest {
    @Test
    fun chromeIsUsedWheneverItOffersATrustedWebActivity() {
        assertEquals(
            Providers.Choice("com.android.chrome", true, "Chrome is the default browser"),
            Providers.choose("com.android.chrome", pickedTrusted = true, chromeTrusted = true),
        )
        val overSamsung = Providers.choose("com.sec.android.app.sbrowser", pickedTrusted = true, chromeTrusted = true)
        assertEquals("com.android.chrome", overSamsung.provider)
        assertEquals(true, overSamsung.trusted)
        assertEquals("Chrome, though the default browser is com.sec.android.app.sbrowser", overSamsung.why)
        assertEquals("com.android.chrome", Providers.choose(null, false, chromeTrusted = true).provider)
    }

    @Test
    fun withoutChromeTheDefaultBrowserIsUsedAsItOffersItself() {
        val samsung = Providers.choose("com.sec.android.app.sbrowser", pickedTrusted = true, chromeTrusted = false)
        assertEquals("com.sec.android.app.sbrowser", samsung.provider)
        assertEquals(true, samsung.trusted)
        val plain = Providers.choose("org.mozilla.firefox", pickedTrusted = false, chromeTrusted = false)
        assertEquals("org.mozilla.firefox", plain.provider)
        assertEquals(false, plain.trusted)
    }

    @Test
    fun noBrowserIsNoChoice() {
        assertEquals(null, Providers.choose(null, pickedTrusted = false, chromeTrusted = false).provider)
    }
}
