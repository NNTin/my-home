package xyz.nntin.myhome.camera

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NamesTest {
    @Test
    fun aNewObjectIsNamedFirstThenEachAtMostOnceASecond() {
        val schedule = WordsSchedule()
        assertEquals(1, schedule.due(listOf(1, 2), 0))
        schedule.asked(1, 0)
        assertEquals(2, schedule.due(listOf(1, 2), 100))
        schedule.asked(2, 100)
        assertNull(schedule.due(listOf(1, 2), 900))
        assertEquals(1, schedule.due(listOf(1, 2), 1_000))
        schedule.asked(1, 1_000)
        assertEquals(3, schedule.due(listOf(1, 2, 3), 1_050))
    }

    @Test
    fun anObjectThatLeftIsForgottenAndNamedAgainWhenItReturns() {
        val schedule = WordsSchedule()
        schedule.asked(7, 0)
        assertNull(schedule.due(listOf(7), 10))
        assertNull(schedule.due(emptyList(), 20))
        assertEquals(7, schedule.due(listOf(7), 30))
    }

    @Test
    fun aCropIsPaddedByATenthAtLeast64PixelsAndInsideTheFrame() {
        assertArrayEquals(intArrayOf(90, 90, 210, 210), CropBox.of(intArrayOf(100, 100, 200, 200), 480, 640))
        assertArrayEquals(intArrayOf(18, 18, 82, 82), CropBox.of(intArrayOf(40, 40, 60, 60), 480, 640))
        assertArrayEquals(intArrayOf(0, 0, 64, 64), CropBox.of(intArrayOf(0, 0, 10, 10), 480, 640))
        assertArrayEquals(intArrayOf(0, 0, 480, 640), CropBox.of(intArrayOf(-50, -50, 600, 700), 480, 640))
        assertNull(CropBox.of(intArrayOf(10, 10, 10, 20), 480, 640))
        assertNull(CropBox.of(intArrayOf(0, 0, 10, 10), 40, 40))
    }

    @Test
    fun theShareCountsObjectsWithASpecificName() {
        val counts = NameCounts()
        assertNull(counts.share())
        counts.add(3, 1)
        counts.add(1, 1)
        assertEquals(0.5, counts.share()!!, 1e-9)
        counts.clear()
        assertNull(counts.share())
    }

    @Test
    fun theCategoriesAreTheFourKnownOnesEachOnce() {
        assertEquals(listOf("furniture", "people"), Categories.parse("furniture,people"))
        assertEquals(emptyList<String>(), Categories.parse(""))
        assertNull(Categories.parse(null))
        assertNull(Categories.parse("furniture,furniture"))
        assertNull(Categories.parse("faces"))
        assertEquals(listOf("furniture", "animals", "other"), Categories.DEFAULT)
    }

    @Test
    fun aCameraThatWasNeverToldNamesObjectsWithTheClassifier() {
        assertEquals("classifier", Names.DEFAULT)
        assertEquals(listOf("coarse", "words", "classifier"), Names.ALL)
    }

    @Test
    fun theFactorySurfaceWithoutNameTablesNamesCoarselyWhateverIsStored() {
        assertEquals("classifier", Names.inUse("classifier", tables = true))
        assertEquals("words", Names.inUse("words", tables = true))
        for (stored in Names.ALL) assertEquals("coarse", Names.inUse(stored, tables = false))
    }
}
