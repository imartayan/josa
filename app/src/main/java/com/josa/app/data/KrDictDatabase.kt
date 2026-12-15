package com.josa.app.data

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import com.josa.core.DictDetail
import com.josa.core.DictLookup
import com.josa.core.DictRelation
import com.josa.core.DictSense
import com.josa.core.DictSummary
import org.json.JSONArray
import java.io.File
import java.io.FileOutputStream

class KrDictDatabase(context: Context) : DictLookup {

    private val appContext = context.applicationContext
    @Volatile
    private var db: SQLiteDatabase? = null

    private fun openDb(): SQLiteDatabase {
        db?.let { return it }
        synchronized(this) {
            db?.let { return it }
            val dbFile = ensureExtracted()
            return SQLiteDatabase.openDatabase(
                dbFile.absolutePath,
                null,
                SQLiteDatabase.OPEN_READONLY
            ).also { db = it }
        }
    }

    private fun ensureExtracted(): File {
        val dbFile = appContext.getDatabasePath(DB_NAME)
        val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (isExtractedDbCurrent(dbFile, prefs.getInt(KEY_DB_VERSION, 0))) return dbFile
        dbFile.parentFile?.mkdirs()
        val tmp = File(dbFile.parentFile, "$DB_NAME.tmp")
        appContext.assets.open(ASSET_NAME).use { src ->
            FileOutputStream(tmp).use { out ->
                src.copyTo(out, bufferSize = 65536)
            }
        }
        if (dbFile.exists()) dbFile.delete()
        check(tmp.renameTo(dbFile)) { "Failed to move extracted KRDict DB into place" }
        prefs.edit().putInt(KEY_DB_VERSION, DB_ASSET_VERSION).apply()
        return dbFile
    }

    fun warmUp() {
        openDb()
    }

    fun hasFrench(): Boolean {
        val database = openDb()
        return database.rawQuery(
            "SELECT value FROM meta WHERE key = 'has_fr'",
            null
        ).use { c -> c.moveToFirst() && c.getString(0) == "1" }
    }

    override fun findByTerms(terms: Set<String>): Map<String, List<DictSummary>> {
        if (terms.isEmpty()) return emptyMap()
        val database = openDb()
        val result = HashMap<String, MutableList<DictSummary>>()
        for (chunk in terms.chunked(500)) {
            val placeholders = chunk.joinToString(",") { "?" }
            val sql = """
                SELECT id, term, homonym, pos, unit, level, origin, pron,
                       en_gloss, en_defn, fr_gloss, fr_defn
                FROM entries
                WHERE term IN ($placeholders)
                ORDER BY level DESC, homonym ASC
            """.trimIndent()
            database.rawQuery(sql, chunk.toTypedArray()).use { c ->
                while (c.moveToNext()) {
                    val summary = DictSummary(
                        id = c.getLong(0),
                        term = c.getString(1),
                        homonym = c.getInt(2),
                        pos = c.getString(3),
                        unit = c.getString(4),
                        level = c.getInt(5),
                        origin = c.getString(6),
                        pron = c.getString(7),
                        enGloss = c.getString(8),
                        enDefn = c.getString(9),
                        frGloss = c.getString(10),
                        frDefn = c.getString(11)
                    )
                    result.getOrPut(summary.term) { mutableListOf() }.add(summary)
                }
            }
        }
        return result
    }

    override fun findPatterns(compacts: Set<String>): Map<String, DictSummary> {
        if (compacts.isEmpty()) return emptyMap()
        val database = openDb()
        val result = HashMap<String, DictSummary>()
        for (chunk in compacts.chunked(500)) {
            val placeholders = chunk.joinToString(",") { "?" }
            val sql = """
                SELECT p.compact, e.id, e.term, e.homonym, e.pos, e.unit, e.level,
                       e.origin, e.pron, e.en_gloss, e.en_defn, e.fr_gloss, e.fr_defn
                FROM patterns p
                JOIN entries e ON e.id = p.entry_id
                WHERE p.compact IN ($placeholders)
            """.trimIndent()
            database.rawQuery(sql, chunk.toTypedArray()).use { c ->
                while (c.moveToNext()) {
                    result[c.getString(0)] = DictSummary(
                        id = c.getLong(1),
                        term = c.getString(2),
                        homonym = c.getInt(3),
                        pos = c.getString(4),
                        unit = c.getString(5),
                        level = c.getInt(6),
                        origin = c.getString(7),
                        pron = c.getString(8),
                        enGloss = c.getString(9),
                        enDefn = c.getString(10),
                        frGloss = c.getString(11),
                        frDefn = c.getString(12)
                    )
                }
            }
        }
        return result
    }

    fun loadDetail(summary: DictSummary): DictDetail {
        val database = openDb()
        var forms = ""
        var sensesJson = "[]"
        var conjJson = ""
        database.rawQuery(
            "SELECT forms, senses_json, conj_json FROM entries WHERE id = ?",
            arrayOf(summary.id.toString())
        ).use { c ->
            if (c.moveToFirst()) {
                forms = c.getString(0)
                sensesJson = c.getString(1)
                conjJson = c.getString(2)
            }
        }
        return DictDetail(
            summary = summary,
            forms = forms,
            senses = parseSenses(sensesJson),
            conjugations = parseConjugations(conjJson)
        )
    }

    fun loadDetailById(entryId: Long): DictDetail? {
        val database = openDb()
        return database.rawQuery(
            """
            SELECT id, term, homonym, pos, unit, level, origin, pron,
                   en_gloss, en_defn, fr_gloss, fr_defn, forms, senses_json, conj_json
            FROM entries
            WHERE id = ?
            """.trimIndent(),
            arrayOf(entryId.toString())
        ).use { c ->
            if (!c.moveToFirst()) return@use null
            val summary = DictSummary(
                id = c.getLong(0),
                term = c.getString(1),
                homonym = c.getInt(2),
                pos = c.getString(3),
                unit = c.getString(4),
                level = c.getInt(5),
                origin = c.getString(6),
                pron = c.getString(7),
                enGloss = c.getString(8),
                enDefn = c.getString(9),
                frGloss = c.getString(10),
                frDefn = c.getString(11)
            )
            DictDetail(
                summary = summary,
                forms = c.getString(12),
                senses = parseSenses(c.getString(13)),
                conjugations = parseConjugations(c.getString(14))
            )
        }
    }

    fun findByHanja(ch: Char, limit: Int = 15): List<DictSummary> {
        if (limit <= 0) return emptyList()
        val database = openDb()
        val out = mutableListOf<DictSummary>()
        val seen = HashSet<String>()
        database.rawQuery(
            """
            SELECT id, term, homonym, pos, unit, level, origin, pron,
                   en_gloss, en_defn, fr_gloss, fr_defn
            FROM entries
            WHERE origin LIKE ?
            ORDER BY level DESC, homonym ASC
            LIMIT ?
            """.trimIndent(),
            arrayOf("%$ch%", (limit * 2).toString())
        ).use { c ->
            while (c.moveToNext() && out.size < limit) {
                val summary = DictSummary(
                    id = c.getLong(0),
                    term = c.getString(1),
                    homonym = c.getInt(2),
                    pos = c.getString(3),
                    unit = c.getString(4),
                    level = c.getInt(5),
                    origin = c.getString(6),
                    pron = c.getString(7),
                    enGloss = c.getString(8),
                    enDefn = c.getString(9),
                    frGloss = c.getString(10),
                    frDefn = c.getString(11)
                )
                if (seen.add("${summary.term}#${summary.homonym}")) {
                    out.add(summary)
                }
            }
        }
        return out
    }

    fun close() {
        synchronized(this) {
            db?.close()
            db = null
        }
    }

    companion object {
        private const val DB_NAME = "krdict.db"
        private const val ASSET_NAME = "krdict.db"
        private const val PREFS_NAME = "josa_prefs"
        private const val KEY_DB_VERSION = "krdict_db_version"
        internal const val DB_ASSET_VERSION = 9

        // An empty file (interrupted or bad extraction) must be re-extracted, not opened.
        internal fun isExtractedDbCurrent(dbFile: File, storedVersion: Int): Boolean =
            dbFile.length() > 0 && storedVersion == DB_ASSET_VERSION

        fun parseConjugations(json: String): List<Pair<String, String>> {
            if (json.isBlank()) return emptyList()
            val arr = JSONArray(json)
            return List(arr.length()) { i ->
                val pair = arr.getJSONArray(i)
                pair.getString(0) to pair.getString(1)
            }
        }

        fun parseSenses(json: String): List<DictSense> {
            val arr = JSONArray(json)
            return List(arr.length()) { i ->
                val obj = arr.getJSONObject(i)
                val patterns = obj.optJSONArray("p")?.let { pa ->
                    List(pa.length()) { pa.getString(it) }
                }.orEmpty()
                val examples = obj.optJSONArray("ex")?.let { ea ->
                    List(ea.length()) { ea.getString(it) }
                }.orEmpty()
                val relations = obj.optJSONArray("r")?.let { ra ->
                    List(ra.length()) { ri ->
                        val item = ra.getJSONArray(ri)
                        DictRelation(
                            type = item.getString(0),
                            term = item.getString(1),
                            entryId = item.getLong(2)
                        )
                    }
                }.orEmpty()
                DictSense(
                    enGloss = obj.optString("eg", ""),
                    enDefn = obj.optString("ed", ""),
                    frGloss = obj.optString("fg", ""),
                    frDefn = obj.optString("fd", ""),
                    koDefn = obj.optString("ko", ""),
                    patterns = patterns,
                    examples = examples,
                    relations = relations
                )
            }
        }
    }
}
