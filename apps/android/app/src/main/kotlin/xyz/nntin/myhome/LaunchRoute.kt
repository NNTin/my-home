package xyz.nntin.myhome

import java.net.URI
import java.net.URISyntaxException

object LaunchRoute {
    private const val MAX_LENGTH = 2048
    private const val MEASURE = "android=measure"
    private val segment = Regex("[A-Za-z0-9][A-Za-z0-9._~-]{0,63}")
    private val homeId = Regex("[A-Za-z0-9._-]{1,64}")

    fun resolve(
        origin: String,
        requested: String?,
    ): String {
        val start = "$origin/"
        if (requested == null || requested.length > MAX_LENGTH) return start
        val uri =
            try {
                URI(requested)
            } catch (_: URISyntaxException) {
                return start
            }
        if ("${uri.scheme}://${uri.rawAuthority}" != origin) return start
        val path = pathOf(uri.rawPath ?: "") ?: return start
        val kept = listOfNotNull(homeOf(uri.rawQuery), measureOf(path, uri.rawQuery))
        return if (kept.isEmpty()) "$origin$path" else "$origin$path?${kept.joinToString("&")}"
    }

    private fun pathOf(raw: String): String? {
        if (raw == "" || raw == "/") return "/"
        val parts = raw.removeSuffix("/").split("/").drop(1)
        if (parts.firstOrNull() != "catalog") return null
        if (parts.size == 1) return "/catalog"
        if (parts.size != 3 || !parts.drop(1).all(segment::matches)) return null
        return "/catalog/${parts[1]}/${parts[2]}"
    }

    private fun homeOf(rawQuery: String?): String? =
        rawQuery
            ?.split("&")
            ?.firstOrNull { it.startsWith("home=") }
            ?.removePrefix("home=")
            ?.takeIf(homeId::matches)
            ?.let { "home=$it" }

    private fun measureOf(
        path: String,
        rawQuery: String?,
    ): String? = MEASURE.takeIf { path == "/" && rawQuery?.split("&")?.contains(MEASURE) == true }
}
