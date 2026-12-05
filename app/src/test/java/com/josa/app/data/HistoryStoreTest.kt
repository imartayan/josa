package com.josa.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class HistoryStoreTest {

    @get:Rule
    val tmp = TemporaryFolder()

    @Test
    fun recordStarDeleteClearAndRoundTripJson() {
        val store = HistoryStore(File(tmp.root, "history.json"))

        store.record("첫 번째 문장.", now = 1000L)
        store.record("두 번째 문장.", now = 2000L)
        // Re-recording with different whitespace bumps timestamp and deduplicates
        val afterBump = store.record("첫  번째\n문장.", now = 3000L)
        assertEquals(listOf("첫  번째\n문장.", "두 번째 문장."), afterBump.map { it.text })

        val afterStar = store.toggleStar("두 번째 문장.")
        assertTrue(afterStar.first { it.text == "두 번째 문장." }.starred)
        assertFalse(afterStar.first { it.text == "첫  번째\n문장." }.starred)

        // Export JSON
        val exported = HistoryStore.toJson(afterStar)

        // Clear unstarred keeps only starred
        val afterClear = store.clearUnstarred()
        assertEquals(listOf("두 번째 문장."), afterClear.map { it.text })

        // Delete removes individual item
        assertTrue(store.delete("두번째문장.").isEmpty())

        // Import merges back cleanly ignoring whitespace and preserves stars / newer timestamps
        store.record("두번째 문장.", now = 5000L)
        val (merged, count) = store.importJson(exported)
        assertEquals(2, count)
        assertEquals(listOf("두번째 문장.", "첫  번째\n문장."), merged.map { it.text })
        assertTrue(merged.first { it.text == "두번째 문장." }.starred)
        assertEquals(5000L, merged.first { it.text == "두번째 문장." }.timestamp)
    }
}
