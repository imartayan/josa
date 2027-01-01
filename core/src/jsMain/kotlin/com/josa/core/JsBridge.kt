@file:OptIn(ExperimentalJsExport::class)

package com.josa.core

import kotlin.js.ExperimentalJsExport
import kotlin.js.JsExport

@JsExport
class JsRawToken(
    val form: String,
    val tag: String,
    val wordPosition: Int,
    val start: Int,
    val length: Int
)

@JsExport
class JsDictSummary(
    val id: Double,
    val term: String,
    val homonym: Int,
    val pos: String,
    val unit: String,
    val level: Int,
    val origin: String,
    val pron: String,
    val enGloss: String,
    val enDefn: String,
    val frGloss: String,
    val frDefn: String
)

@JsExport
class JsAlternate(
    val entryId: Double,
    val term: String,
    val homonym: Int,
    val level: Int,
    val levelStars: String,
    val meaning: String
)

@JsExport
class JsMappedPiece(
    val form: String,
    val tag: String,
    val start: Int,
    val length: Int,
    val role: String,
    val entryId: Double,
    val term: String,
    val homonym: Int,
    val posLabel: String,
    val level: Int,
    val levelStars: String,
    val meaning: String,
    val isGrammar: Boolean,
    val alternates: Array<JsAlternate>
)

@JsExport
class JsWordGroup(
    val surface: String,
    val wordPosition: Int,
    val pieces: Array<JsMappedPiece>
)

@JsExport
class JsMatchedPattern(
    val entryId: Double,
    val term: String,
    val meaning: String,
    val pieceKeys: Array<String>
)

@JsExport
class JsBreakdownResult(
    val words: Array<JsWordGroup>,
    val patterns: Array<JsMatchedPattern>
)

private fun JsDictSummary.toCore(): DictSummary = DictSummary(
    id = id.toLong(),
    term = term,
    homonym = homonym,
    pos = pos,
    unit = unit,
    level = level,
    origin = origin,
    pron = pron,
    enGloss = enGloss,
    enDefn = enDefn,
    frGloss = frGloss,
    frDefn = frDefn
)

@JsExport
fun analyzeTokens(
    sentence: String,
    rawTokens: Array<JsRawToken>,
    langCode: String,
    findByTerms: (Array<String>) -> Array<JsDictSummary>,
    findPatterns: (Array<String>) -> Array<JsDictSummary>
): JsBreakdownResult {
    val lang = if (langCode == "fr") DisplayLang.FR else DisplayLang.EN
    val lookup = object : DictLookup {
        override fun findByTerms(terms: Set<String>): Map<String, List<DictSummary>> {
            if (terms.isEmpty()) return emptyMap()
            val found = findByTerms(terms.toTypedArray())
            val map = HashMap<String, MutableList<DictSummary>>()
            for (item in found) {
                val summary = item.toCore()
                map.getOrPut(summary.term) { mutableListOf() }.add(summary)
            }
            return map
        }

        override fun findPatterns(compacts: Set<String>): Map<String, DictSummary> {
            if (compacts.isEmpty()) return emptyMap()
            val found = findPatterns(compacts.toTypedArray())
            val map = HashMap<String, DictSummary>()
            for (item in found) {
                val summary = item.toCore()
                val key = summary.term.replace(" ", "")
                if (key !in map) map[key] = summary
            }
            return map
        }
    }

    val tokens = rawTokens.map {
        RawToken(it.form, it.tag, it.wordPosition, it.start, it.length)
    }
    val result = SentenceBreakdown.analyzeFull(sentence, tokens, lookup)
    val words = result.words.map { g ->
        JsWordGroup(
            surface = g.surface,
            wordPosition = g.wordPosition,
            pieces = g.pieces.map { p ->
                val e = p.entry
                JsMappedPiece(
                    form = p.form,
                    tag = p.tag,
                    start = p.start,
                    length = p.length,
                    role = p.role.name.lowercase(),
                    entryId = e?.id?.toDouble() ?: -1.0,
                    term = e?.term ?: p.form,
                    homonym = e?.homonym ?: 0,
                    posLabel = e?.posLabel(lang) ?: p.tag,
                    level = e?.level ?: 0,
                    levelStars = e?.levelStars() ?: "",
                    meaning = e?.shortMeaning(lang) ?: "",
                    isGrammar = e?.isGrammar ?: false,
                    alternates = p.alternates.map { alt ->
                        JsAlternate(
                            entryId = alt.id.toDouble(),
                            term = alt.term,
                            homonym = alt.homonym,
                            level = alt.level,
                            levelStars = alt.levelStars(),
                            meaning = alt.shortMeaning(lang)
                        )
                    }.toTypedArray()
                )
            }.toTypedArray()
        )
    }.toTypedArray()

    val patterns = result.patterns.map { pat ->
        JsMatchedPattern(
            entryId = pat.entry.id.toDouble(),
            term = pat.entry.term,
            meaning = pat.entry.shortMeaning(lang),
            pieceKeys = pat.pieceKeys.toTypedArray()
        )
    }.toTypedArray()

    return JsBreakdownResult(words = words, patterns = patterns)
}
