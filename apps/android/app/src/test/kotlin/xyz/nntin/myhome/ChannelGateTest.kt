package xyz.nntin.myhome

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ChannelGateTest {
    @Test
    fun aValidatedSessionRequestsTheChannelWhenThePageHasLoaded() {
        val gate = ChannelGate()
        assertFalse(gate.validation(true))
        assertTrue(gate.navigationFinished())
    }

    @Test
    fun aValidationThatArrivesAfterThePageHasLoadedRequestsTheChannel() {
        val gate = ChannelGate()
        assertFalse(gate.navigationFinished())
        assertTrue(gate.validation(true))
    }

    @Test
    fun onePageLoadGetsOneRequest() {
        val gate = ChannelGate()
        gate.validation(true)
        assertTrue(gate.navigationFinished())
        assertFalse(gate.validation(true))
        assertTrue(gate.navigationFinished())
    }

    @Test
    fun aRefusedValidationRequestsNothingAndIsAskedAgain() {
        val gate = ChannelGate()
        assertTrue(gate.needsValidation)
        assertFalse(gate.validation(false))
        assertFalse(gate.navigationFinished())
        assertTrue(gate.needsValidation)
        assertTrue(gate.validation(true))
        assertFalse(gate.needsValidation)
    }

    @Test
    fun aValidationWithdrawnLaterStopsTheRequests() {
        val gate = ChannelGate()
        gate.validation(true)
        gate.validation(false)
        assertFalse(gate.navigationFinished())
    }
}
