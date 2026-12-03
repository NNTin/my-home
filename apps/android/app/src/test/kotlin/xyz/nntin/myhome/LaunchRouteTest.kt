package xyz.nntin.myhome

import org.junit.Assert.assertEquals
import org.junit.Test

class LaunchRouteTest {
    private val origin = "https://home-staging.nntin.xyz"

    private fun resolved(requested: String?) = LaunchRoute.resolve(origin, requested)

    @Test
    fun aLaunchWithoutALinkOpensTheViewer() {
        assertEquals("$origin/", resolved(null))
    }

    @Test
    fun theViewerAndTheCatalogueAreKept() {
        assertEquals("$origin/", resolved("$origin/"))
        assertEquals("$origin/", resolved(origin))
        assertEquals("$origin/catalog", resolved("$origin/catalog"))
        assertEquals("$origin/catalog", resolved("$origin/catalog/"))
        assertEquals("$origin/catalog/furniture/tall-cabinet", resolved("$origin/catalog/furniture/tall-cabinet"))
    }

    @Test
    fun onlyTheHomeOfTheQueryIsKept() {
        assertEquals("$origin/?home=home", resolved("$origin/?code=abc&home=home&state=xyz#fragment"))
        assertEquals("$origin/catalog?home=home", resolved("$origin/catalog?home=home"))
        assertEquals("$origin/", resolved("$origin/?home=a%2Fb"))
        assertEquals("$origin/", resolved("$origin/?nonce=1"))
    }

    @Test
    fun theMeasurementPageIsKeptOnTheViewerOnly() {
        assertEquals("$origin/?android=measure", resolved("$origin/?android=measure"))
        assertEquals("$origin/?android=measure", resolved("$origin?android=measure"))
        assertEquals("$origin/?home=home&android=measure", resolved("$origin/?android=measure&home=home&x=1"))
        assertEquals("$origin/catalog", resolved("$origin/catalog?android=measure"))
        assertEquals("$origin/", resolved("$origin/?android=other"))
        assertEquals("$origin/", resolved("$origin/?android=measure2"))
        assertEquals("$origin/", resolved("$origin/?render=measure"))
        assertEquals("$origin/", resolved("https://home.nntin.xyz/?android=measure"))
    }

    @Test
    fun anotherOriginOpensTheViewer() {
        assertEquals("$origin/", resolved("https://home.nntin.xyz/catalog"))
        assertEquals("$origin/", resolved("http://home-staging.nntin.xyz/catalog"))
        assertEquals("$origin/", resolved("https://home-staging.nntin.xyz:8443/catalog"))
        assertEquals("$origin/", resolved("https://user@home-staging.nntin.xyz/catalog"))
        assertEquals("$origin/", resolved("https://home-staging.nntin.xyz.example.org/catalog"))
        assertEquals("$origin/", resolved("myhome-staging://open"))
    }

    @Test
    fun aPathOutsideTheAppLinksOpensTheViewer() {
        assertEquals("$origin/", resolved("$origin/api/homes"))
        assertEquals("$origin/", resolved("$origin/downloads/android/latest.apk"))
        assertEquals("$origin/", resolved("$origin/outpost.goauthentik.io/callback"))
        assertEquals("$origin/", resolved("$origin/catalog/furniture"))
        assertEquals("$origin/", resolved("$origin/catalog/furniture/a/b"))
        assertEquals("$origin/", resolved("$origin/catalog/furniture/..%2F..%2Fapi"))
        assertEquals("$origin/", resolved("$origin/catalog/../api"))
    }

    @Test
    fun anUnreadableOrOversizedLinkOpensTheViewer() {
        assertEquals("$origin/", resolved("https://home-staging.nntin.xyz/ca talog"))
        assertEquals("$origin/", resolved("$origin/catalog?home=" + "a".repeat(3000)))
    }
}
