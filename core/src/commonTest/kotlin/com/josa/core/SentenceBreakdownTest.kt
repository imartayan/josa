package com.josa.core

import kotlin.test.Test
import kotlin.test.assertEquals

class SentenceBreakdownTest {

    private fun entry(
        id: Long,
        term: String,
        pos: String = "명사",
        unit: String = "단어",
        level: Int = 0,
        homonym: Int = 0,
        enGloss: String = "",
        enDefn: String = "",
        frGloss: String = "",
        frDefn: String = ""
    ) = DictSummary(
        id = id,
        term = term,
        homonym = homonym,
        pos = pos,
        unit = unit,
        level = level,
        origin = "",
        pron = "",
        enGloss = enGloss,
        enDefn = enDefn,
        frGloss = frGloss,
        frDefn = frDefn
    )

    private val fakeLookup = object : DictLookup {
        private val entries = listOf(
            entry(1, "친구", "명사", level = 3, enGloss = "friend", frGloss = "ami"),
            entry(2, "한테", "조사", enGloss = "hante", enDefn = "A postpositional particle referring to the ownership or location of an object.", frDefn = "à quelqu'un"),
            entry(3, "만들다", "동사", level = 3, enGloss = "make"),
            entry(4, "-어", "어미", enGloss = "-eo", enDefn = "A connective ending used when..."),
            entry(5, "주다", "보조 동사", level = 3, enGloss = "juda", enDefn = "A word indicating that the action..."),
            entry(6, "-었-", "어미", enGloss = "-eot-", enDefn = "An ending of a word used to indicate past."),
            entry(7, "-는데", "어미", enGloss = "-neunde", enDefn = "A connective ending used to talk in advance..."),
            entry(8, "배", "명사", level = 3, homonym = 1, enGloss = "belly"),
            entry(9, "배", "명사", level = 2, homonym = 2, enGloss = "pear"),
            entry(10, "배", "동사", level = 1, homonym = 3, enGloss = "soak"),
            entry(11, "공부하다", "동사", level = 3, enGloss = "study"),
            entry(12, "유익하다", "형용사", level = 2, enGloss = "useful"),
            entry(13, "혹독히", "부사", level = 1, enGloss = "harshly"),
            entry(14, "-ㄹ", "어미", enGloss = "-l", enDefn = "An ending of a word..."),
            entry(15, "-ㅂ니다", "어미", enGloss = "-pnida", enDefn = "A sentence-final ending..."),
            entry(16, "-에요", "어미", enGloss = "-eyo", enDefn = "A sentence-final ending..."),
            entry(17, "-ㄴ가", "어미", enGloss = "-nga", enDefn = "An ending..."),
            entry(18, "-어야지", "어미", enGloss = "-eoyaji", enDefn = "An ending..."),
            entry(19, "-으십시오", "어미", enGloss = "-eusipsio", enDefn = "An ending..."),
            entry(20, "이다", "조사", enGloss = "ida", enDefn = "A predicate particle..."),
            entry(21, "그럼", "감탄사", level = 3, enGloss = "of course"),
            entry(22, "-거든요", "", unit = "문법‧표현", enDefn = "An ending used to give a reason."),
            entry(23, "-거니와", "어미", enDefn = "A connective ending used to acknowledge the preceding statement and add another.")
        ).groupBy { it.term }

        override fun findByTerms(terms: Set<String>): Map<String, List<DictSummary>> =
            terms.mapNotNull { t -> entries[t]?.let { t to it } }.toMap()
    }

    @Test
    fun normalizesJongseongAndJoinsIntoOpenSyllable() {
        assertEquals("ㄹ", SentenceBreakdown.normalizeJamo("ᆯ"))
        assertEquals("ㅂ니다", SentenceBreakdown.normalizeJamo("ᆸ니다"))
        assertEquals("으십시오", SentenceBreakdown.joinJamo("으시", "ᆸ시오"))
        assertEquals("먹ㅂ", SentenceBreakdown.joinJamo("먹", "ᆸ").let(SentenceBreakdown::normalizeJamo))
    }

    @Test
    fun usesCuratedGrammarGlossesAndStripsKrdictBoilerplate() {
        val sentence = "친구한테 만들어 줬는데."
        val tokens = listOf(
            RawToken("친구", "NNG", 0, 0, 2),
            RawToken("한테", "JKB", 0, 2, 2),
            RawToken("만들", "VV", 1, 5, 2),
            RawToken("어", "EC", 1, 7, 1),
            RawToken("주", "VX", 2, 9, 1),
            RawToken("었", "EP", 2, 9, 1),
            RawToken("는데", "EC", 2, 10, 2),
            RawToken(".", "SF", 2, 12, 1)
        )
        val groups = SentenceBreakdown.analyze(sentence, tokens, fakeLookup)
        assertEquals(3, groups.size)
        assertEquals("friend", groups[0].pieces[0].entry?.shortMeaning(DisplayLang.EN))
        assertEquals("to (someone, casual)", groups[0].pieces[1].entry?.shortMeaning(DisplayLang.EN))
        assertEquals("à quelqu'un", groups[0].pieces[1].entry?.shortMeaning(DisplayLang.FR))
        assertEquals("do for someone", groups[2].pieces[0].entry?.shortMeaning(DisplayLang.EN))
        assertEquals("past tense", groups[2].pieces[1].entry?.shortMeaning(DisplayLang.EN))
        assertEquals("background / contrast (\"but, so\")", groups[2].pieces[2].entry?.shortMeaning(DisplayLang.EN))

        val rare = fakeLookup.findByTerms(setOf("-거니와"))["-거니와"]!!.first()
        assertEquals(
            "acknowledge the preceding statement and add another.",
            rare.shortMeaning(DisplayLang.EN)
        )
    }

    @Test
    fun mergesDerivedStemsAndEpEfAndAppliesFallbacks() {
        val sentence = "공부하고 유익합니다 혹독히 읽으십시오 거예요 가능한가요 해야죠 그럼요 거든요"
        val tokens = listOf(
            RawToken("공부", "NNG", 0, 0, 2),
            RawToken("하", "XSV", 0, 2, 1),
            RawToken("유익", "NNG", 1, 5, 2),
            RawToken("하", "XSA", 1, 7, 1),
            RawToken("ᆸ니다", "EF", 1, 7, 3),
            RawToken("혹독", "XR", 2, 11, 2),
            RawToken("히", "XSM", 2, 13, 1),
            RawToken("으시", "EP", 3, 16, 2),
            RawToken("ᆸ시오", "EF", 3, 17, 2),
            RawToken("이", "VCP", 4, 21, 0),
            RawToken("예요", "EF", 4, 21, 2),
            RawToken("ᆫ가요", "EF", 5, 26, 2),
            RawToken("어야죠", "EF", 6, 30, 3),
            RawToken("그럼요", "IC", 7, 34, 3),
            RawToken("거든요", "EF", 8, 38, 3)
        )
        val groups = SentenceBreakdown.analyze(sentence, tokens, fakeLookup)
        val terms = groups.flatMap { g -> g.pieces.map { it.entry?.term } }
        assertEquals(
            listOf(
                "공부하다",
                "유익하다",
                "-ㅂ니다",
                "혹독히",
                "-으십시오",
                "이다",
                "-에요",
                "-ㄴ가",
                "-어야지",
                "그럼",
                "-거든요"
            ),
            terms
        )
    }

    @Test
    fun ranksHomonymsByPosThenLevel() {
        val groups = SentenceBreakdown.analyze(
            "배",
            listOf(RawToken("배", "NNG", 0, 0, 1)),
            fakeLookup
        )
        assertEquals("belly", groups[0].pieces[0].entry?.enGloss)
    }

    @Test
    fun findsMultiPieceKrdictPatternsLongestFirst() {
        val patternLookup = object : DictLookup {
            private val patEntries = listOf(
                entry(101, "-어 주다", "", unit = "문법‧표현", enDefn = "An expression used to indicate that one does the act for someone."),
                entry(102, "-ㄹ 것", "", unit = "문법‧표현", enDefn = "An expression used to give an order."),
                entry(103, "-ㄹ 것 같다", "", unit = "문법‧표현", enDefn = "An expression used to indicate that the statement is a guess.")
            ).associateBy { it.term.replace(" ", "") }

            private val words = listOf(
                entry(1, "만들다", "동사", level = 3, enGloss = "make"),
                entry(2, "-어", "어미"),
                entry(3, "주다", "보조 동사"),
                entry(4, "오다", "동사", level = 3, enGloss = "come"),
                entry(5, "-ㄹ", "어미"),
                entry(6, "것", "의존 명사", enGloss = "thing"),
                entry(7, "같다", "형용사", enGloss = "be like")
            ).groupBy { it.term }

            override fun findByTerms(terms: Set<String>) =
                terms.mapNotNull { t -> words[t]?.let { t to it } }.toMap()

            override fun findPatterns(compacts: Set<String>) =
                compacts.mapNotNull { c -> patEntries[c]?.let { c to it } }.toMap()
        }

        val res = SentenceBreakdown.analyzeFull(
            "만들어 줘 올 것 같아",
            listOf(
                RawToken("만들", "VV", 0, 0, 2),
                RawToken("어", "EC", 0, 2, 1),
                RawToken("주", "VX", 1, 4, 1),
                RawToken("오", "VV", 2, 6, 1),
                RawToken("ᆯ", "ETM", 2, 6, 1),
                RawToken("것", "NNB", 3, 8, 1),
                RawToken("같", "VA", 4, 10, 1)
            ),
            patternLookup
        )
        assertEquals(listOf("-어 주다", "-ㄹ 것 같다"), res.patterns.map { it.entry.term })
        assertEquals(listOf("0:1", "1:0"), res.patterns[0].pieceKeys)
        assertEquals("one does the act for someone.", res.patterns[0].entry.shortMeaning())
    }

    @Test
    fun mergesNounVerbCompounds() {
        val compoundLookup = object : DictLookup {
            private val words = listOf(
                entry(2147, "걱정", "명사", level = 3, enGloss = "worry"),
                entry(2152, "걱정되다", "동사", level = 3, enGloss = "be worried"),
                entry(10, "되다", "동사", level = 3, enGloss = "become"),
                entry(11, "-어", "어미")
            ).groupBy { it.term }

            override fun findByTerms(terms: Set<String>) =
                terms.mapNotNull { t -> words[t]?.let { t to it } }.toMap()
        }

        val groups = SentenceBreakdown.analyze(
            "걱정돼",
            listOf(
                RawToken("걱정", "NNG", 0, 0, 2),
                RawToken("되", "VV", 0, 2, 1),
                RawToken("어", "EC", 0, 2, 1)
            ),
            compoundLookup
        )
        assertEquals(listOf("걱정되다", "-어"), groups[0].pieces.map { it.entry?.term })
    }

    @Test
    fun mergesNominalCompoundsAndChainsVerbDerivation() {
        val lookup = object : DictLookup {
            private val words = listOf(
                entry(1, "구체화", "명사", level = 1, enGloss = "materialization"),
                entry(2, "구체화하다", "동사", level = 1, enGloss = "materialize"),
                entry(3, "신제품", "명사", level = 2, enGloss = "new product"),
                entry(4, "산성비", "명사", level = 2, enGloss = "acid rain"),
                entry(5, "톡탁", "부사", level = 1, enGloss = "tap tap"),
                entry(6, "-었-", "어미"),
                entry(7, "-다", "어미")
            ).groupBy { it.term }

            override fun findByTerms(terms: Set<String>) =
                terms.mapNotNull { t -> words[t]?.let { t to it } }.toMap()
        }

        val chained = SentenceBreakdown.analyze(
            "구체화했다",
            listOf(
                RawToken("구체", "NNG", 0, 0, 2),
                RawToken("화", "XSN", 0, 2, 1),
                RawToken("하", "XSV", 0, 3, 1),
                RawToken("엇", "EP", 0, 3, 1),
                RawToken("다", "EF", 0, 4, 1)
            ),
            lookup
        )
        assertEquals(listOf("구체화하다", "-었-", "-다"), chained[0].pieces.map { it.entry?.term })

        val nounCompounds = SentenceBreakdown.analyze(
            "신제품 산성비 톡탁",
            listOf(
                RawToken("신", "XPN", 0, 0, 1),
                RawToken("제품", "NNG", 0, 1, 2),
                RawToken("산성", "NNG", 1, 4, 2),
                RawToken("비", "NNG", 1, 6, 1),
                RawToken("톡", "MAG", 2, 8, 1),
                RawToken("탁", "MAG", 2, 9, 1)
            ),
            lookup
        )
        assertEquals(listOf("신제품", "산성비", "톡탁"), nounCompounds.map { it.pieces[0].entry?.term })
    }

    @Test
    fun attachesSamePosHomonymAlternates() {
        val homonymLookup = object : DictLookup {
            private val words = listOf(
                DictSummary(1, "배", 1, "명사", "단어", 3, "", "", "belly", ""),
                DictSummary(2, "배", 2, "명사", "단어", 3, "", "", "boat", ""),
                DictSummary(3, "배", 3, "명사", "단어", 3, "", "", "pear", ""),
                DictSummary(4, "배", 5, "의존 명사", "단어", 3, "", "", "glass", "")
            ).groupBy { it.term }

            override fun findByTerms(terms: Set<String>) =
                terms.mapNotNull { t -> words[t]?.let { t to it } }.toMap()
        }

        val groups = SentenceBreakdown.analyze(
            "배",
            listOf(RawToken("배", "NNG", 0, 0, 1)),
            homonymLookup
        )
        val piece = groups[0].pieces[0]
        assertEquals(1L, piece.entry?.id)
        assertEquals(listOf(2L, 3L), piece.alternates.map { it.id })
    }
}
