package com.josa.core

enum class DisplayLang(val code: String, val label: String) {
    EN("en", "EN"),
    FR("fr", "FR")
}

data class RawToken(
    val form: String,
    val tag: String,
    val wordPosition: Int,
    val start: Int,
    val length: Int
)

data class DictSummary(
    val id: Long,
    val term: String,
    val homonym: Int,
    val pos: String,
    val unit: String,
    val level: Int,
    val origin: String,
    val pron: String,
    val enGloss: String,
    val enDefn: String,
    val frGloss: String = "",
    val frDefn: String = ""
) {
    val isGrammar: Boolean
        get() = pos in GRAMMAR_POS || unit == "문법‧표현"

    fun shortMeaning(lang: DisplayLang = DisplayLang.EN): String {
        val gloss = if (lang == DisplayLang.FR) frGloss else enGloss
        val defn = if (lang == DisplayLang.FR) frDefn else enDefn
        val fallbackGloss = if (lang == DisplayLang.FR) enGloss else frGloss
        val fallbackDefn = if (lang == DisplayLang.FR) enDefn else frDefn
        if (isGrammar) {
            val rawDefn = defn.ifEmpty { fallbackDefn }
            if (lang == DisplayLang.EN || (frDefn.isEmpty() && frGloss.isEmpty())) {
                return GrammarGlosses.concise(term, pos, unit, rawDefn)
                    .ifEmpty { gloss.ifEmpty { fallbackGloss } }
                    .trimStart('#')
                    .trim()
            }
            return rawDefn.ifEmpty { gloss }.trimStart('#').trim()
        }
        val primary = gloss.ifEmpty { defn }.ifEmpty { fallbackGloss }.ifEmpty { fallbackDefn }
        return primary.trimStart('#').trim()
    }

    fun posLabel(lang: DisplayLang = DisplayLang.EN): String {
        val key = if (unit == "단어") pos else unit
        val pair = POS_LABELS[key] ?: return key
        return if (lang == DisplayLang.FR) pair.second else pair.first
    }

    fun levelStars(): String = when (level) {
        3 -> "★★★"
        2 -> "★★"
        1 -> "★"
        else -> ""
    }
}

data class DictRelation(
    val type: String,
    val term: String,
    val entryId: Long
)

data class DictSense(
    val enGloss: String,
    val enDefn: String,
    val frGloss: String,
    val frDefn: String,
    val koDefn: String,
    val patterns: List<String>,
    val examples: List<String>,
    val relations: List<DictRelation> = emptyList()
) {
    fun gloss(lang: DisplayLang = DisplayLang.EN): String =
        (if (lang == DisplayLang.FR) frGloss else enGloss)
            .ifEmpty { if (lang == DisplayLang.FR) enGloss else frGloss }

    fun defn(lang: DisplayLang = DisplayLang.EN): String =
        (if (lang == DisplayLang.FR) frDefn else enDefn)
            .ifEmpty { if (lang == DisplayLang.FR) enDefn else frDefn }
}

data class DictDetail(
    val summary: DictSummary,
    val forms: String,
    val senses: List<DictSense>,
    val conjugations: List<Pair<String, String>> = emptyList()
)

enum class PieceRole { NOUN, VERB, ADJECTIVE, MODIFIER, PARTICLE, ENDING, AFFIX }

data class MappedPiece(
    val form: String,
    val tag: String,
    val wordPosition: Int,
    val start: Int = 0,
    val length: Int = 0,
    val role: PieceRole,
    val entry: DictSummary?,
    val alternates: List<DictSummary> = emptyList()
)

data class WordGroup(
    val surface: String,
    val wordPosition: Int,
    val pieces: List<MappedPiece>
)

data class MatchedPattern(
    val entry: DictSummary,
    val pieceKeys: List<String>
)

data class BreakdownResult(
    val words: List<WordGroup>,
    val patterns: List<MatchedPattern>
)

interface DictLookup {
    fun findByTerms(terms: Set<String>): Map<String, List<DictSummary>>
    fun findPatterns(compacts: Set<String>): Map<String, DictSummary> = emptyMap()
}

private const val JONGSEONG_COMPAT = "ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ"

private val SKIP_TAGS = setOf(
    "SF", "SP", "SS", "SSO", "SSC", "SE", "SO", "SW", "SB",
    "SH", "SL", "SN", "W_URL", "W_EMAIL", "W_MENTION", "W_HASHTAG",
    "W_SERIAL", "W_EMOJI", "Z_CODA", "Z_SIOT", "UN"
)

private val NOUN_TAGS = setOf("NNG", "NNP", "NNB", "NR", "NP")
private val VERB_TAGS = setOf("VV", "VX")
private val ADJ_TAGS = setOf("VA", "VCP", "VCN")
private val PREDICATE_TAGS = setOf("VV", "VA", "VX", "VCP", "VCN")
private val ENDING_TAGS = setOf("EP", "EF", "EC", "ETN", "ETM")
private val PARTICLE_TAGS = setOf("JKS", "JKC", "JKG", "JKO", "JKB", "JKV", "JKQ", "JX", "JC")
private val AFFIX_TAGS = setOf("XPN", "XSN", "XSV", "XSA", "XSM")
private val GRAMMAR_POS = setOf("조사", "어미", "보조 동사", "보조 형용사", "접사")

private val TAG_TO_POS: Map<String, List<String>> = mapOf(
    "NNG" to listOf("명사", "의존 명사"),
    "NNP" to listOf("명사"),
    "NNB" to listOf("의존 명사", "명사"),
    "NR" to listOf("수사", "명사", "관형사"),
    "NP" to listOf("대명사"),
    "VV" to listOf("동사", "보조 동사", "접사"),
    "VA" to listOf("형용사", "보조 형용사"),
    "VX" to listOf("보조 동사", "보조 형용사", "동사", "형용사"),
    "VCP" to listOf("조사"),
    "VCN" to listOf("형용사"),
    "MM" to listOf("관형사"),
    "MAG" to listOf("부사"),
    "MAJ" to listOf("부사"),
    "IC" to listOf("감탄사"),
    "JKS" to listOf("조사"),
    "JKC" to listOf("조사"),
    "JKG" to listOf("조사"),
    "JKO" to listOf("조사"),
    "JKB" to listOf("조사"),
    "JKV" to listOf("조사"),
    "JKQ" to listOf("조사"),
    "JX" to listOf("조사"),
    "JC" to listOf("조사"),
    "EP" to listOf("어미"),
    "EF" to listOf("어미", "품사 없음", ""),
    "EC" to listOf("어미", "품사 없음", ""),
    "ETN" to listOf("어미"),
    "ETM" to listOf("어미"),
    "XPN" to listOf("접사"),
    "XSN" to listOf("접사"),
    "XSV" to listOf("접사", "동사"),
    "XSA" to listOf("접사", "형용사"),
    "XSM" to listOf("접사"),
    "XR" to listOf("명사", "형용사", "부사")
)

private val POS_LABELS: Map<String, Pair<String, String>> = mapOf(
    "명사" to ("Noun" to "Nom"),
    "의존 명사" to ("Bound noun" to "Nom dépendant"),
    "대명사" to ("Pronoun" to "Pronom"),
    "수사" to ("Numeral" to "Numéral"),
    "동사" to ("Verb" to "Verbe"),
    "보조 동사" to ("Aux verb" to "Verbe auxiliaire"),
    "형용사" to ("Adjective" to "Adjectif"),
    "보조 형용사" to ("Aux adj" to "Adjectif auxiliaire"),
    "관형사" to ("Determiner" to "Déterminant"),
    "부사" to ("Adverb" to "Adverbe"),
    "감탄사" to ("Interjection" to "Interjection"),
    "조사" to ("Particle" to "Particule"),
    "어미" to ("Ending" to "Terminaison"),
    "접사" to ("Affix" to "Affixe"),
    "문법‧표현" to ("Grammar" to "Grammaire"),
    "관용구" to ("Idiom" to "Expression"),
    "속담" to ("Proverb" to "Proverbe"),
    "구" to ("Phrase" to "Locution")
)

object SentenceBreakdown {

    fun normalizeJamo(text: String): String {
        val sb = StringBuilder(text.length)
        for (c in text) {
            if (c in '\u11A8'..'\u11C2') {
                sb.append(JONGSEONG_COMPAT[c.code - 0x11A8])
            } else {
                sb.append(c)
            }
        }
        return sb.toString()
    }

    fun joinJamo(left: String, right: String): String {
        if (left.isNotEmpty() && right.isNotEmpty() && right[0] in '\u11A8'..'\u11C2') {
            val code = left.last().code
            if (code in 0xAC00..0xD7A3 && (code - 0xAC00) % 28 == 0) {
                val composed = (code + (right[0].code - 0x11A7)).toChar()
                return left.dropLast(1) + composed + right.substring(1)
            }
        }
        return left + right
    }

    fun baseTag(tag: String): String = tag.substringBefore('-')

    private fun roleFor(tag: String): PieceRole = when {
        tag in NOUN_TAGS -> PieceRole.NOUN
        tag in VERB_TAGS -> PieceRole.VERB
        tag in ADJ_TAGS -> PieceRole.ADJECTIVE
        tag in PARTICLE_TAGS -> PieceRole.PARTICLE
        tag in ENDING_TAGS -> PieceRole.ENDING
        tag in AFFIX_TAGS -> PieceRole.AFFIX
        else -> PieceRole.MODIFIER
    }

    private fun candidatesFor(form: String, tag: String): List<String> {
        val norm = normalizeJamo(form)
        return when {
            tag in PREDICATE_TAGS -> buildList {
                add(norm + "다")
                if (tag == "VV") add("-${norm}다")
            }
            tag == "EP" -> buildList {
                add("-$norm-")
                add("-$norm")
                if (norm == "엇") add("-었-")
            }
            tag in ENDING_TAGS -> buildList {
                add("-$norm")
                if (tag == "EF") {
                    when {
                        norm == "예요" -> add("-에요")
                        norm.endsWith("요") && norm.length > 1 -> add("-${norm.dropLast(1)}")
                        norm.endsWith("죠") && norm.length > 1 -> {
                            add("-${norm.dropLast(1)}지요")
                            add("-${norm.dropLast(1)}지")
                        }
                    }
                }
            }
            tag in PARTICLE_TAGS -> listOf(norm)
            tag == "XPN" -> listOf("$norm-", norm)
            tag == "XSV" || tag == "XSA" -> listOf("-${norm}다", "${norm}다", "-$norm")
            tag == "XSN" || tag == "XSM" -> listOf("-$norm", norm)
            tag == "XR" -> listOf(norm, norm + "하다")
            tag == "IC" -> buildList {
                add(norm)
                if (norm.endsWith("요") && norm.length > 1) add(norm.dropLast(1))
            }
            else -> listOf(norm)
        }
    }

    private fun isNominalCompoundPair(tA: String, tB: String): Boolean =
        (tA in setOf("XR", "NNG", "NNP") && (tB == "XSM" || tB == "XSN")) ||
            (tA == "XPN" && tB == "NNG") ||
            (tA == "NNG" && tB == "NNG") ||
            (tA == tB && (tA == "XR" || tA == "MAG"))

    private fun collectMergeCandidates(tokens: List<RawToken>): Set<String> {
        val terms = HashSet<String>()
        for (i in 0 until tokens.size - 1) {
            val a = tokens[i]
            val b = tokens[i + 1]
            if (a.wordPosition != b.wordPosition) continue
            val tA = baseTag(a.tag)
            val tB = baseTag(b.tag)
            if (isNominalCompoundPair(tA, tB)) {
                val comb = normalizeJamo(a.form + b.form)
                terms += comb
                if (i + 2 < tokens.size && tokens[i + 2].wordPosition == a.wordPosition) {
                    val tC = baseTag(tokens[i + 2].tag)
                    if (tC in setOf("XSV", "XSA", "VV")) {
                        terms += normalizeJamo(a.form + b.form + tokens[i + 2].form) + "다"
                    }
                }
            }
            if (tB in setOf("XSV", "XSA") && tA in setOf("NNG", "NNP", "XR", "MAG", "MM", "NR")) {
                terms += normalizeJamo(a.form + b.form) + "다"
            } else if ((tA == "XR" || tA == "MAG" || tA == "NNG") && tB == "VV") {
                terms += normalizeJamo(a.form + b.form) + "다"
            } else if (tA == "EP" && tB == "EF") {
                terms += "-" + normalizeJamo(b.form)
                terms += "-" + normalizeJamo(joinJamo(a.form, b.form))
            }
        }
        return terms
    }

    private fun mergeNominalCompounds(
        tokens: List<RawToken>,
        index: Map<String, List<DictSummary>>
    ): List<RawToken> {
        val out = ArrayList<RawToken>(tokens.size)
        var i = 0
        while (i < tokens.size) {
            val tok = tokens[i]
            val tTag = baseTag(tok.tag)
            if (i + 1 < tokens.size) {
                val nxt = tokens[i + 1]
                val nTag = baseTag(nxt.tag)
                val sameWord = tok.wordPosition == nxt.wordPosition
                val spanLen = (nxt.start + nxt.length - tok.start).coerceAtLeast(tok.length)
                if (sameWord && isNominalCompoundPair(tTag, nTag)) {
                    val compound = normalizeJamo(tok.form + nxt.form)
                    val entries = index[compound]
                    if (entries != null) {
                        val mergedTag = when {
                            nTag == "XSM" -> "MAG"
                            nTag == "XSN" -> "NNG"
                            tTag == "XPN" -> if (entries.any { it.pos == "명사" }) "NNG" else null
                            tTag == "NNG" && nTag == "NNG" -> when {
                                entries.any { it.pos == "명사" } -> "NNG"
                                entries.any { it.pos == "부사" } -> "MAG"
                                else -> null
                            }
                            else -> tTag
                        }
                        if (mergedTag != null) {
                            out += RawToken(tok.form + nxt.form, mergedTag, tok.wordPosition, tok.start, spanLen)
                            i += 2
                            continue
                        }
                    }
                }
            }
            out += RawToken(tok.form, tTag, tok.wordPosition, tok.start, tok.length)
            i += 1
        }
        return out
    }

    private fun mergeTokens(
        tokens: List<RawToken>,
        index: Map<String, List<DictSummary>>
    ): List<RawToken> {
        val pass1 = mergeNominalCompounds(tokens, index)
        val out = ArrayList<RawToken>(pass1.size)
        var i = 0
        while (i < pass1.size) {
            val tok = pass1[i]
            val tTag = tok.tag
            if (i + 1 < pass1.size) {
                val nxt = pass1[i + 1]
                val nTag = nxt.tag
                val sameWord = tok.wordPosition == nxt.wordPosition
                val spanLen = (nxt.start + nxt.length - tok.start).coerceAtLeast(tok.length)
                if (sameWord && nTag in setOf("XSV", "XSA") &&
                    tTag in setOf("NNG", "NNP", "XR", "MAG", "MM", "NR")
                ) {
                    val compound = normalizeJamo(tok.form + nxt.form) + "다"
                    if (compound in index) {
                        val newTag = if (nTag == "XSV") "VV" else "VA"
                        out += RawToken(tok.form + nxt.form, newTag, tok.wordPosition, tok.start, spanLen)
                        i += 2
                        continue
                    }
                }
                if (sameWord && (tTag == "XR" || tTag == "MAG" || tTag == "NNG") && nTag == "VV") {
                    val compound = normalizeJamo(tok.form + nxt.form) + "다"
                    if (compound in index) {
                        out += RawToken(tok.form + nxt.form, "VV", tok.wordPosition, tok.start, spanLen)
                        i += 2
                        continue
                    }
                }
                if (sameWord && tTag == "EP" && nTag == "EF") {
                    val efAlone = "-" + normalizeJamo(nxt.form)
                    val joined = joinJamo(tok.form, nxt.form)
                    val combined = "-" + normalizeJamo(joined)
                    if (efAlone !in index && combined in index) {
                        out += RawToken(joined, "EF", tok.wordPosition, tok.start, spanLen)
                        i += 2
                        continue
                    }
                }
            }
            out += tok
            i += 1
        }
        return out
    }

    private fun pickBest(entries: List<DictSummary>, tag: String): DictSummary? {
        if (entries.isEmpty()) return null
        val prefs = TAG_TO_POS[tag].orEmpty()
        for (want in prefs) {
            val match = entries.firstOrNull { it.pos == want }
            if (match != null) return match
        }
        if (tag in ENDING_TAGS) {
            entries.firstOrNull { it.unit == "문법‧표현" }?.let { return it }
        }
        return entries.first()
    }

    private fun lookupWithAlternates(
        form: String,
        tag: String,
        index: Map<String, List<DictSummary>>
    ): Pair<DictSummary?, List<DictSummary>> {
        for (cand in candidatesFor(form, tag)) {
            val entries = index[cand] ?: continue
            val best = when {
                tag in PARTICLE_TAGS -> entries.firstOrNull { it.pos == "조사" }
                tag in ENDING_TAGS -> entries.firstOrNull {
                    it.pos == "어미" || it.unit == "문법‧표현"
                }
                else -> pickBest(entries, tag)
            }
            if (best != null) {
                val alts = entries.filter {
                    it.id != best.id && it.pos == best.pos && it.unit == best.unit
                }
                return best to alts
            }
        }
        return null to emptyList()
    }

    fun analyze(
        sentence: String,
        rawTokens: List<RawToken>,
        lookup: DictLookup
    ): List<WordGroup> {
        if (rawTokens.isEmpty()) return emptyList()

        val allTerms = HashSet<String>()
        allTerms += collectMergeCandidates(rawTokens)
        for (tok in rawTokens) {
            val tag = baseTag(tok.tag)
            if (tag !in SKIP_TAGS) allTerms += candidatesFor(tok.form, tag)
        }
        val initialIndex = lookup.findByTerms(allTerms)
        val merged = mergeTokens(rawTokens, initialIndex)

        val missingTerms = HashSet<String>()
        for (tok in merged) {
            if (tok.tag in SKIP_TAGS) continue
            for (cand in candidatesFor(tok.form, tok.tag)) {
                if (cand !in allTerms) missingTerms += cand
            }
        }
        val index = if (missingTerms.isEmpty()) {
            initialIndex
        } else {
            initialIndex + lookup.findByTerms(missingTerms)
        }

        // Group contiguous tokens with the same wordPosition (wordPosition can
        // reset to 0 if Kiwi splits internal sub-sentences, so never reuse an
        // earlier bucket).
        val groups = ArrayList<Pair<Int, MutableList<Pair<RawToken, MappedPiece>>>>()
        var lastRawWp = Int.MIN_VALUE
        for (tok in merged) {
            if (tok.tag in SKIP_TAGS) continue
            val (entry, alternates) = lookupWithAlternates(tok.form, tok.tag, index)
            if (tok.wordPosition != lastRawWp) {
                groups += groups.size to mutableListOf()
                lastRawWp = tok.wordPosition
            }
            val groupIdx = groups.last().first
            val piece = MappedPiece(
                form = normalizeJamo(tok.form),
                tag = tok.tag,
                wordPosition = groupIdx,
                start = tok.start,
                length = tok.length,
                role = roleFor(tok.tag),
                entry = entry,
                alternates = alternates
            )
            groups.last().second.add(tok to piece)
        }

        return groups.map { (wp, items) ->
            val startIdx = items.minOf { it.first.start }.coerceIn(0, sentence.length)
            val endIdx = items.maxOf { it.first.start + it.first.length }.coerceIn(startIdx, sentence.length)
            val surface = sentence.substring(startIdx, endIdx).trim()
                .ifEmpty { items.joinToString("") { it.second.form } }
            WordGroup(
                surface = surface,
                wordPosition = wp,
                pieces = items.map { it.second }
            )
        }
    }

    /**
     * Find multi-piece KRDict grammar patterns (문법‧표현) using longest-match
     * sliding windows over consecutive mapped dictionary terms. Zero hardcoded
     * pattern list: every match comes directly from KRDict's patterns table.
     */
    fun findPatterns(groups: List<WordGroup>, lookup: DictLookup): List<MatchedPattern> {
        val flat = ArrayList<Pair<String, String>>() // (pieceKey, term)
        for (g in groups) {
            g.pieces.forEachIndexed { idx, p ->
                flat += "${g.wordPosition}:$idx" to (p.entry?.term ?: p.form)
            }
        }
        if (flat.size < 2) return emptyList()

        val maxWindow = 5
        val candidates = HashSet<String>()
        for (i in flat.indices) {
            val sb = StringBuilder(flat[i].second)
            val limit = minOf(flat.size, i + maxWindow)
            for (j in i + 1 until limit) {
                sb.append(flat[j].second)
                candidates += sb.toString()
            }
        }
        val matched = lookup.findPatterns(candidates)
        if (matched.isEmpty()) return emptyList()

        val out = ArrayList<MatchedPattern>()
        var i = 0
        while (i < flat.size) {
            var hit: Pair<Int, DictSummary>? = null
            val maxSpan = minOf(maxWindow, flat.size - i)
            for (span in maxSpan downTo 2) {
                val key = buildString {
                    for (k in i until i + span) append(flat[k].second)
                }
                val entry = matched[key]
                if (entry != null) {
                    hit = span to entry
                    break
                }
            }
            if (hit != null) {
                val (span, entry) = hit
                out += MatchedPattern(
                    entry = entry,
                    pieceKeys = (i until i + span).map { flat[it].first }
                )
                i += span
            } else {
                i += 1
            }
        }
        return out
    }

    fun analyzeFull(
        sentence: String,
        rawTokens: List<RawToken>,
        lookup: DictLookup
    ): BreakdownResult {
        val words = analyze(sentence, rawTokens, lookup)
        val patterns = findPatterns(words, lookup)
        return BreakdownResult(words = words, patterns = patterns)
    }
}
