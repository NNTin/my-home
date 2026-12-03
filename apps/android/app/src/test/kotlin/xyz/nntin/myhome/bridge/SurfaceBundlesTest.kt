package xyz.nntin.myhome.bridge

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.nio.file.Files

class SurfaceBundlesTest {
    private val fixture = JSONObject(File("../../../packages/shared/test-fixtures/android/surface.json").readText())
    private val contents = fixture.getJSONObject("contents")
    private val directory = Files.createTempDirectory("surfaces").toFile()
    private val surfaces = SurfaceBundles(directory)

    private fun manifest() = JSONObject(fixture.getJSONObject("manifest").toString())

    private fun content(name: String): ByteArray = contents.getString(name).toByteArray(Charsets.UTF_8)

    private fun refused(
        code: String,
        manifest: JSONObject,
        contentOf: (String) -> ByteArray = ::content,
    ) {
        try {
            surfaces.install(manifest, contentOf)
            fail("installed, and should have been refused as $code")
        } catch (failure: BridgeFailure) {
            assertEquals(code, failure.code)
        }
    }

    private fun firstFile(manifest: JSONObject) = manifest.getJSONArray("files").getJSONObject(0)

    @Test
    fun aBundleIsInstalledWithEveryFileOfItsManifestAndBecomesTheCurrentOne() {
        assertNull(surfaces.current())
        val state = surfaces.install(manifest(), ::content)
        assertEquals(manifest().getString("bundle"), state.getString("bundle"))
        assertEquals(1, state.getInt("surfaceProtocol"))
        val installed = surfaces.current()!!
        assertEquals(contents.getString("index.html"), File(installed, "index.html").readText())
        assertEquals(contents.getString("surface.js"), File(installed, "surface.js").readText())
        assertEquals(state.toString(), surfaces.install(manifest(), ::content).toString())
        assertEquals(state.toString(), SurfaceBundles(directory).state().toString())
    }

    @Test
    fun aFileThatIsNotTheOneNamedIsNotInstalled() {
        refused("integrity-failed", manifest()) { "other bytes".toByteArray() }
        assertNull(surfaces.current())
        surfaces.install(manifest(), ::content)
        val current = surfaces.current()!!.name
        val changed = manifest()
        firstFile(changed).put("sha256", "a".repeat(64))
        refused("integrity-failed", changed)
        val renamed = fixture.getJSONObject("manifest").toString().replace("surface.css", "other.css")
        refused("integrity-failed", JSONObject(renamed))
        refused("integrity-failed", manifest().put("bundle", "b".repeat(64)))
        assertEquals(current, surfaces.current()!!.name)
        assertTrue(directory.listFiles()!!.none { it.name.endsWith(".part") })
    }

    @Test
    fun aTransferThatStopsLeavesNothingBehindAndCanBeDoneAgain() {
        try {
            surfaces.install(manifest()) { name ->
                if (name == "surface.js") throw IllegalStateException("the transfer stopped")
                content(name)
            }
            fail("installed a bundle whose transfer stopped")
        } catch (_: IllegalStateException) {
            assertNull(surfaces.current())
        }
        assertTrue(directory.listFiles()!!.none { it.name.endsWith(".part") })
        surfaces.install(manifest(), ::content)
        assertEquals(manifest().getString("bundle"), surfaces.current()!!.name)
    }

    @Test
    fun aNameIsAFileOfTheBundleAndNeverAPath() {
        for (name in listOf("../escape.js", "sub/dir.js", "/etc/passwd", "manifest.json", ".hidden.js", "x.png")) {
            val changed = manifest()
            firstFile(changed).put("name", name)
            refused("invalid-request", changed)
        }
        assertNull(surfaces.current())
    }

    @Test
    fun aSurfaceHasBoundsAndAProtocolThisAppKnows() {
        refused("unsupported", manifest().put("surfaceProtocol", 2))
        refused("invalid-request", manifest().put("entry", "surface.js"))
        refused("invalid-request", manifest().put("entry", "missing.html"))
        val large = manifest()
        firstFile(large).put("size", SurfaceBundles.MAX_BYTES.toInt() + 1)
        refused("invalid-request", large)
        val twice = manifest()
        twice.getJSONArray("files").put(firstFile(manifest()))
        refused("invalid-request", twice)
        refused("invalid-request", JSONObject().put("surfaceProtocol", 1))
    }
}
