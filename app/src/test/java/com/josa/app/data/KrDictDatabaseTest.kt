package com.josa.app.data

import com.josa.core.DisplayLang
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class KrDictDatabaseTest {

    @Test
    fun parsesDetailJsonSenses() {
        val json = """[{"eg":"friend","ed":"A close person.","ko":"가깝게 지내는 사람.","p":["~와 친구"],"ex":["좋은 친구"]}]"""
        val senses = KrDictDatabase.parseSenses(json)
        assertEquals(1, senses.size)
        assertEquals("friend", senses[0].gloss(DisplayLang.EN))
        assertEquals("A close person.", senses[0].defn(DisplayLang.EN))
        assertEquals(listOf("좋은 친구"), senses[0].examples)
        assertTrue(senses[0].patterns.contains("~와 친구"))
    }

    @Test
    fun parsesConjugationJson() {
        val conj = KrDictDatabase.parseConjugations("""[["Polite present","만들어요"],["Formal","만듭니다"]]""")
        assertEquals(listOf("Polite present" to "만들어요", "Formal" to "만듭니다"), conj)
        assertEquals(emptyList<Pair<String, String>>(), KrDictDatabase.parseConjugations(""))
    }

    @Test
    fun reextractsMissingEmptyOrOutdatedDb() {
        val version = KrDictDatabase.DB_ASSET_VERSION
        val file = File.createTempFile("krdict", ".db").apply { deleteOnExit() }
        assertFalse(KrDictDatabase.isExtractedDbCurrent(file, version))
        file.writeBytes(byteArrayOf(1))
        assertTrue(KrDictDatabase.isExtractedDbCurrent(file, version))
        assertFalse(KrDictDatabase.isExtractedDbCurrent(file, version - 1))
        file.delete()
        assertFalse(KrDictDatabase.isExtractedDbCurrent(file, version))
    }
}
