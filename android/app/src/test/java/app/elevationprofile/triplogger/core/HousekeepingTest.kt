package app.elevationprofile.triplogger.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class HousekeepingTest {
    private val day = Housekeeping.DAY_MS

    @Test
    fun warnsOnLowSpaceAndOldPendingData() {
        val now = 1_000 * day
        assertTrue(Housekeeping.warnings(5_000_000_000, now - 10 * day, now).isEmpty())
        assertTrue(Housekeeping.warnings(-1, null, now).isEmpty()) // unknown free space
        assertTrue(Housekeeping.warnings(900_000_000, null, now).single().contains("0.9 GB"))
        assertTrue(Housekeeping.warnings(5_000_000_000, now - 61 * day, now).single().contains("61 days"))
        assertEquals(2, Housekeeping.warnings(100, now - 90 * day, now).size)
    }

    @Test
    fun autoExportDays() {
        val today = LocalDate.of(2026, 12, 11)
        assertEquals(listOf(LocalDate.of(2026, 12, 10)), Housekeeping.autoExportDays(null, today))
        assertEquals(emptyList<LocalDate>(), Housekeeping.autoExportDays(LocalDate.of(2026, 12, 10), today))
        assertEquals(
            listOf(LocalDate.of(2026, 12, 9), LocalDate.of(2026, 12, 10)),
            Housekeeping.autoExportDays(LocalDate.of(2026, 12, 8), today),
        )
        val catchUp = Housekeeping.autoExportDays(LocalDate.of(2026, 10, 1), today)
        assertEquals(7, catchUp.size)
        assertEquals(LocalDate.of(2026, 12, 10), catchUp.last())
    }

    @Test
    fun ranges() {
        val a = LocalDate.of(2026, 12, 1)
        assertEquals(3, Housekeeping.days(a, a.plusDays(2)).size)
        assertNull(Housekeeping.checkRange(a, a))
        assertNotNull(Housekeeping.checkRange(a, a.minusDays(1)))
        assertNull(Housekeeping.checkRange(a, a.plusDays(30)))
        assertNotNull(Housekeeping.checkRange(a, a.plusDays(31)))
    }
}
