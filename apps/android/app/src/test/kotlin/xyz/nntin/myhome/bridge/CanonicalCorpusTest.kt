package xyz.nntin.myhome.bridge

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class CanonicalCorpusTest {
    private val corpus =
        JSONArray(File("../../../packages/shared/test-fixtures/android/canonical-corpus.json").readText())

    @Test
    fun everyContextTheSchemaAcceptsIsCanonicalAsInTypeScriptAndKotlinRefusesOnlyWhatItRefuses() {
        assertTrue(corpus.length() >= 300)
        var compared = 0
        for (index in 0 until corpus.length()) {
            val entry = corpus.getJSONObject(index)
            val accepted = entry.getBoolean("accepted")
            val canonical =
                try {
                    CanonicalJson.of(JSONObject(entry.getString("json")))
                } catch (failure: BridgeFailure) {
                    assertTrue("entry $index: accepted by the schema, refused by Kotlin: ${failure.message}", !accepted)
                    continue
                }
            if (accepted) {
                assertEquals("entry $index", entry.getString("canonical"), canonical)
                compared++
            }
        }
        assertTrue(compared > 100)
    }

    @Test
    fun aLoneSurrogateIsEscapedAsJavaScriptDoesAndAPairIsKept() {
        val value = JSONObject().put("k", "\ud800x\udc00\uD83D\uDE00")
        assertEquals("{\"k\":\"\\ud800x\\udc00\uD83D\uDE00\"}", CanonicalJson.of(value))
    }

    @Test
    fun keysThatAreArrayIndicesComeFirstInNumericOrderAsJavaScriptOrdersThem() {
        assertEquals(
            """{"9":1,"10":2,"4294967294":3,"01":4,"4294967295":5,"a":6}""",
            CanonicalJson.of(JSONObject("""{"a":6,"4294967295":5,"01":4,"10":2,"4294967294":3,"9":1}""")),
        )
    }
}
