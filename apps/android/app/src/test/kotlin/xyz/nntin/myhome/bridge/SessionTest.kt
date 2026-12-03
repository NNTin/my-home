package xyz.nntin.myhome.bridge

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import xyz.nntin.myhome.BuildConfig
import java.io.File

class SessionTest {
    private val fixture = JSONObject(File("../../../packages/shared/test-fixtures/android/context.json").readText())
    private val keys = Session.keysOf(fixture.getJSONObject("publicKeys").toString())
    private var now = 1_000L

    private fun context() = JSONObject(fixture.getJSONObject("context").toString())

    private fun session(
        environment: String = "staging",
        accepted: Map<String, ByteArray> = keys,
    ) = Session(environment, accepted, { now }) { context().getString("nonce") }

    private fun refused(
        code: String,
        bind: () -> Unit,
    ) {
        try {
            bind()
            fail("bound, and should have been refused as $code")
        } catch (failure: BridgeFailure) {
            assertEquals(code, failure.code)
        }
    }

    @Test
    fun theCanonicalFormIsTheOneTheApiSigned() {
        val unsigned = context()
        unsigned.remove("signature")
        assertEquals(fixture.getString("canonical"), CanonicalJson.of(unsigned))
    }

    @Test
    fun theCanonicalFormSortsKeysAndEscapesAsJavaScriptDoes() {
        val value = JSONObject("""{"b":[1,{"z":null,"a":true}],"a":"x/\"\\\n\u0001é"}""")
        assertEquals("""{"a":"x/\"\\\n\u0001é","b":[1,{"a":true,"z":null}]}""", CanonicalJson.of(value))
    }

    @Test
    fun aSignedContextForTheOutstandingChallengeBindsItsPrincipal() {
        val session = session()
        assertNull(session.principal())
        assertEquals(context().getString("nonce"), session.challenge().getString("nonce"))
        val bound = session.bind(context())
        assertTrue(bound.getBoolean("bound"))
        assertEquals(300_000L, bound.getLong("expiresInMs"))
        assertEquals("the-owner", session.principal())
    }

    @Test
    fun aChallengeIsUsedOnce() {
        val session = session()
        session.challenge()
        session.bind(context())
        refused("not-authorized") { session.bind(context()) }
    }

    @Test
    fun aContextWithoutAChallengeIsRefused() {
        refused("not-authorized") { session().bind(context()) }
    }

    @Test
    fun aChangedContextAnUnknownKeyAndAnotherEnvironmentAreRefused() {
        val session = session()
        session.challenge()
        refused("not-authorized") { session.bind(context().put("principalId", "someone-else")) }
        refused("not-authorized") { session.bind(context().put("keyId", "unknown")) }
        val production = session(environment = "production")
        production.challenge()
        refused("not-authorized") { production.bind(context()) }
        val noKeys = session(accepted = emptyMap())
        noKeys.challenge()
        refused("not-authorized") { noKeys.bind(context()) }
        assertNull(session.principal())
    }

    @Test
    fun anUnsignedContextIsUnsupportedNotAnError() {
        val session = session()
        session.challenge()
        val unsigned = context()
        unsigned.remove("signature")
        unsigned.remove("keyId")
        refused("unsupported") { session.bind(unsigned) }
    }

    @Test
    fun aChallengeExpiresAfterAMinuteOnTheAppsOwnClock() {
        val session = session()
        session.challenge()
        now += Session.CHALLENGE_MS + 1
        refused("expired-operation") { session.bind(context()) }
        now -= 10 * Session.CHALLENGE_MS
        session.challenge()
        now -= 1
        refused("expired-operation") { session.bind(context()) }
    }

    @Test
    fun aBindingEndsWithItsLifetimeAndWithClear() {
        val session = session()
        session.challenge()
        session.bind(context())
        now += 299_999
        assertEquals("the-owner", session.principal())
        now += 1
        assertNull(session.principal())
        refused("not-authorized") { session.requirePrincipal() }
        session.challenge()
        session.bind(context())
        assertFalse(session.clear().getBoolean("bound"))
        assertNull(session.principal())
    }

    @Test
    fun theFlavourIsBuiltWithTheKeysOfItsEnvironment() {
        val built = Session.keysOf(BuildConfig.ACCEPTED_CONTEXT_KEYS)
        val expected = if (BuildConfig.ENVIRONMENT == "staging") setOf("staging-1") else emptySet()
        assertEquals(expected, built.keys)
    }

    @Test
    fun keysThatCannotBeReadAcceptNothing() {
        assertTrue(Session.keysOf("{}").isEmpty())
        assertTrue(Session.keysOf("""{"k":"not a key"}""").isEmpty())
        assertTrue(Session.keysOf("""{"k":7}""").isEmpty())
        assertTrue(Session.keysOf("nonsense").isEmpty())
    }

    @Test
    fun oneKeyThatCannotBeReadDoesNotTakeTheOthersWithIt() {
        val listed = JSONObject(fixture.getJSONObject("publicKeys").toString()).put("broken", "not a key")
        assertEquals(keys.keys, Session.keysOf(listed.toString()).keys)
    }

    @Test
    fun aRefusedKeyIsNamedWithTheKeysTheAppAccepts() {
        val other = context().put("keyId", "staging-2")
        val session = session()
        session.challenge()
        try {
            session.bind(other)
            fail("bound a context of a key the app does not accept")
        } catch (failure: BridgeFailure) {
            assertEquals("not-authorized", failure.code)
            val accepted = keys.keys.sorted().joinToString(", ")
            assertEquals(
                "this app does not accept the context's key \"staging-2\": it accepts $accepted",
                failure.message,
            )
        }
        val none = session(accepted = emptyMap())
        none.challenge()
        try {
            none.bind(context())
            fail("bound without any key")
        } catch (failure: BridgeFailure) {
            assertTrue(failure.message.orEmpty().endsWith("it accepts no key"))
        }
    }

    @Test
    fun theKeyOfStagingIsReadWithoutThePlatformsKeyFactory() {
        val staging = Ed25519.publicKeyOfSpki("MCowBQYDK2VwAyEAtdIPEEVQONZ+dXj1nuK0S4cI/RWPw8lwoqXr36L1pi8=")
        assertEquals(Ed25519.KEY_BYTES, staging?.size)
    }
}
