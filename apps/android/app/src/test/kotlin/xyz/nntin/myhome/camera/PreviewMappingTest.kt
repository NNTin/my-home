package xyz.nntin.myhome.camera

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PreviewMappingTest {
    @Test
    fun aQuarterTurnSwapsTheSidesOfTheUprightImage() {
        assertEquals(Pair(640, 480), PreviewMapping.upright(640, 480, 0))
        assertEquals(Pair(480, 640), PreviewMapping.upright(640, 480, 90))
        assertEquals(Pair(640, 480), PreviewMapping.upright(640, 480, 180))
        assertEquals(Pair(480, 640), PreviewMapping.upright(640, 480, 270))
    }

    @Test
    fun aPreviewOfTheImagesShapeShowsTheBoxWhereItIs() {
        val box = PreviewMapping.fractions(intArrayOf(48, 64, 240, 320), 480, 640, 960, 1280)!!
        assertArrayEquals(doubleArrayOf(0.1, 0.1, 0.5, 0.5), box, 1e-9)
    }

    @Test
    fun aTallerPreviewCropsTheSidesOfTheImage() {
        val box = PreviewMapping.fractions(intArrayOf(100, 200, 300, 400), 480, 640, 1080, 2340)!!
        assertArrayEquals(doubleArrayOf(0.026, 0.3125, 0.7031, 0.625), box, 1e-9)
        assertNull(PreviewMapping.fractions(intArrayOf(0, 0, 50, 50), 480, 640, 1080, 2340))
    }

    @Test
    fun aWiderPreviewCropsTheTopAndBottom() {
        val box = PreviewMapping.fractions(intArrayOf(0, 0, 640, 240), 640, 480, 2340, 1080)!!
        assertArrayEquals(doubleArrayOf(0.0, 0.0, 1.0, 0.5), box, 1e-9)
    }

    @Test
    fun noBoxComesOfNothingToMapOnto() {
        assertNull(PreviewMapping.fractions(intArrayOf(10, 10, 20, 20), 0, 640, 1080, 2340))
        assertNull(PreviewMapping.fractions(intArrayOf(10, 10, 20, 20), 480, 640, 0, 2340))
        assertNull(PreviewMapping.fractions(intArrayOf(10, 10, 20), 480, 640, 1080, 2340))
        assertNull(PreviewMapping.fractions(intArrayOf(30, 10, 20, 20), 480, 640, 1080, 2340))
    }
}
