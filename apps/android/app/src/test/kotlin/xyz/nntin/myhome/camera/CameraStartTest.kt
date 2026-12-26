package xyz.nntin.myhome.camera

import org.junit.Assert.assertEquals
import org.junit.Test

class CameraStartTest {
    private val done = mutableListOf<String>()
    private val steps =
        object : CameraStart.Steps {
            override fun warmCamera() {
                done += "warm"
            }

            override fun askPermission() {
                done += "ask"
            }

            override fun bindCamera() {
                done += "bind"
            }

            override fun showSurface() {
                done += "surface"
            }

            override fun closeUnopened() {
                done += "close"
            }

            override fun refusePermission() {
                done += "refuse"
            }
        }

    @Test
    fun theCameraIsWarmedAtOnceAndBoundBeforeTheSurfaceIsMade() {
        val start = CameraStart(true, steps)
        start.begin()
        assertEquals(listOf("warm"), done)
        start.prepared(true)
        assertEquals(listOf("warm"), done)
        start.provider()
        assertEquals(listOf("warm", "bind", "surface"), done)
    }

    @Test
    fun theOrderHoldsWhenTheCameraIsThereBeforeTheOperationIsKnown() {
        val start = CameraStart(true, steps)
        start.begin()
        start.provider()
        assertEquals(listOf("warm"), done)
        start.prepared(true)
        assertEquals(listOf("warm", "bind", "surface"), done)
        start.provider()
        start.prepared(true)
        assertEquals(listOf("warm", "bind", "surface"), done)
    }

    @Test
    fun anUnknownUsedOrExpiredNonceClosesWithoutTheCameraOrASurface() {
        val start = CameraStart(true, steps)
        start.begin()
        start.provider()
        start.prepared(false)
        assertEquals(listOf("warm", "close"), done)
    }

    @Test
    fun withoutThePermissionNothingStartsUntilTheOperationIsKnownThenItIsAsked() {
        val start = CameraStart(false, steps)
        start.begin()
        assertEquals(emptyList<String>(), done)
        start.prepared(true)
        assertEquals(listOf("ask", "surface"), done)
        start.permission(true)
        assertEquals(listOf("ask", "surface", "warm"), done)
        start.provider()
        assertEquals(listOf("ask", "surface", "warm", "bind"), done)
    }

    @Test
    fun aRefusedPermissionIsRefusedAndNothingIsBound() {
        val start = CameraStart(false, steps)
        start.begin()
        start.prepared(true)
        start.permission(false)
        start.provider()
        assertEquals(listOf("ask", "surface", "refuse"), done)
    }

    @Test
    fun withoutThePermissionAnInvalidNonceAsksForNothing() {
        val start = CameraStart(false, steps)
        start.begin()
        start.prepared(false)
        assertEquals(listOf("close"), done)
    }
}
