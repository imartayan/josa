package com.josa.core

/**
 * Concise learner-friendly labels for common Korean particles, endings, and
 * auxiliary verbs/adjectives, plus fallback boilerplate stripping for KRDict's
 * English definitions. Full KRDict text is always shown when opening an entry.
 */
object GrammarGlosses {

    // Keyed by (term, posCategory) where posCategory is "조사", "어미", or "보조".
    private val CURATED: Map<Pair<String, String>, String> = mapOf(
        // Particles (조사)
        ("이" to "조사") to "subject marker",
        ("가" to "조사") to "subject marker",
        ("께서" to "조사") to "subject marker (honorific)",
        ("은" to "조사") to "topic / contrast",
        ("는" to "조사") to "topic / contrast",
        ("을" to "조사") to "object marker",
        ("를" to "조사") to "object marker",
        ("의" to "조사") to "of / 's (possessive)",
        ("에" to "조사") to "at / in / to",
        ("에서" to "조사") to "at / in / from (action)",
        ("에게" to "조사") to "to (someone)",
        ("한테" to "조사") to "to (someone, casual)",
        ("께" to "조사") to "to (honorific)",
        ("에게서" to "조사") to "from (someone)",
        ("한테서" to "조사") to "from (someone, casual)",
        ("로" to "조사") to "to / by / with",
        ("으로" to "조사") to "to / by / with",
        ("부터" to "조사") to "from (starting)",
        ("까지" to "조사") to "until / up to",
        ("와" to "조사") to "and / with",
        ("과" to "조사") to "and / with",
        ("하고" to "조사") to "and / with",
        ("랑" to "조사") to "and / with (casual)",
        ("이랑" to "조사") to "and / with (casual)",
        ("나" to "조사") to "or / about",
        ("이나" to "조사") to "or / about",
        ("도" to "조사") to "also / too",
        ("만" to "조사") to "only",
        ("밖에" to "조사") to "only / nothing but",
        ("마저" to "조사") to "even (the last)",
        ("조차" to "조사") to "even",
        ("마다" to "조사") to "every / each",
        ("처럼" to "조사") to "like / as",
        ("같이" to "조사") to "like / as",
        ("보다" to "조사") to "than (comparison)",
        ("만큼" to "조사") to "as much as",
        ("대로" to "조사") to "as / according to",
        ("뿐" to "조사") to "only / just",
        ("고" to "조사") to "quoting (\"that ...\")",
        ("라고" to "조사") to "quoting (\"that ...\")",
        ("이라고" to "조사") to "quoting (\"that ...\")",
        ("이다" to "조사") to "be (copula)",
        ("아" to "조사") to "calling someone (casual)",
        ("야" to "조사") to "calling someone (casual)",
        ("들" to "조사") to "plural marker",

        // Pre-final endings (EP)
        ("-었-" to "어미") to "past tense",
        ("-았-" to "어미") to "past tense",
        ("-였-" to "어미") to "past tense",
        ("-었었-" to "어미") to "past (no longer true)",
        ("-았었-" to "어미") to "past (no longer true)",
        ("-겠-" to "어미") to "will / guess / intend",
        ("-시-" to "어미") to "honorific",
        ("-으시-" to "어미") to "honorific",
        ("-더-" to "어미") to "recalled past",
        ("-는-" to "어미") to "present (plain)",
        ("-ㄴ-" to "어미") to "present (plain)",

        // Final endings (EF)
        ("-어요" to "어미") to "polite ending",
        ("-아요" to "어미") to "polite ending",
        ("-여요" to "어미") to "polite ending",
        ("-에요" to "어미") to "polite \"is / are\"",
        ("-ㅂ니다" to "어미") to "formal polite ending",
        ("-습니다" to "어미") to "formal polite ending",
        ("-ㅂ니까" to "어미") to "formal polite question",
        ("-습니까" to "어미") to "formal polite question",
        ("-세요" to "어미") to "polite honorific / please",
        ("-으세요" to "어미") to "polite honorific / please",
        ("-십시오" to "어미") to "formal polite \"please\"",
        ("-으십시오" to "어미") to "formal polite \"please\"",
        ("-다" to "어미") to "plain statement",
        ("-ㄴ다" to "어미") to "plain statement",
        ("-는다" to "어미") to "plain statement",
        ("-지" to "어미") to "isn't it? / right?",
        ("-지요" to "어미") to "isn't it? (polite)",
        ("-죠" to "어미") to "isn't it? (polite)",
        ("-네" to "어미") to "oh! (realization)",
        ("-네요" to "어미") to "oh! (polite realization)",
        ("-군" to "어미") to "oh, I see (exclamation)",
        ("-구나" to "어미") to "oh, I see (exclamation)",
        ("-군요" to "어미") to "oh, I see (polite)",
        ("-구먼" to "어미") to "oh, I see (exclamation)",
        ("-ㄹ까" to "어미") to "shall we? / I wonder",
        ("-을까" to "어미") to "shall we? / I wonder",
        ("-ㄹ까요" to "어미") to "shall we? / I wonder (polite)",
        ("-을까요" to "어미") to "shall we? / I wonder (polite)",
        ("-ㄴ가" to "어미") to "soft question",
        ("-은가" to "어미") to "soft question",
        ("-는가" to "어미") to "soft question",
        ("-나" to "어미") to "soft question",
        ("-나요" to "어미") to "soft question (polite)",
        ("-니" to "어미") to "casual question",
        ("-냐" to "어미") to "casual question",
        ("-느냐" to "어미") to "question (plain)",
        ("-자" to "어미") to "let's (casual)",
        ("-라" to "어미") to "command (plain)",
        ("-어라" to "어미") to "command (casual)",
        ("-아라" to "어미") to "command (casual)",
        ("-ㄹ게" to "어미") to "I'll do (promise)",
        ("-을게" to "어미") to "I'll do (promise)",
        ("-ㄹ게요" to "어미") to "I'll do (polite promise)",
        ("-을게요" to "어미") to "I'll do (polite promise)",
        ("-ㄹ래" to "어미") to "want to / will (casual)",
        ("-을래" to "어미") to "want to / will (casual)",
        ("-거든요" to "어미") to "because / you see (polite)",
        ("-잖아요" to "어미") to "as you know (polite)",
        ("-는데요" to "어미") to "background / soft ending (polite)",
        ("-은데요" to "어미") to "background / soft ending (polite)",
        ("-ㄴ데요" to "어미") to "background / soft ending (polite)",
        ("-고요" to "어미") to "and also (polite)",
        ("-더라" to "어미") to "I noticed / recalled",
        ("-더라고요" to "어미") to "I noticed / recalled (polite)",
        ("-대" to "어미") to "they say (hearsay)",
        ("-대요" to "어미") to "they say (polite hearsay)",
        ("-래" to "어미") to "they say (hearsay)",
        ("-래요" to "어미") to "they say (polite hearsay)",

        // Connective endings (EC)
        ("-고" to "어미") to "and / then",
        ("-어서" to "어미") to "so / because / and then",
        ("-아서" to "어미") to "so / because / and then",
        ("-여서" to "어미") to "so / because / and then",
        ("-어" to "어미") to "links verb / casual ending",
        ("-아" to "어미") to "links verb / casual ending",
        ("-여" to "어미") to "links verb / casual ending",
        ("-는데" to "어미") to "background / contrast (\"but, so\")",
        ("-은데" to "어미") to "background / contrast (\"but, so\")",
        ("-ㄴ데" to "어미") to "background / contrast (\"but, so\")",
        ("-지만" to "어미") to "but / although",
        ("-면" to "어미") to "if / when",
        ("-으면" to "어미") to "if / when",
        ("-니까" to "어미") to "because / since",
        ("-으니까" to "어미") to "because / since",
        ("-면서" to "어미") to "while (doing simultaneously)",
        ("-으면서" to "어미") to "while (doing simultaneously)",
        ("-려고" to "어미") to "in order to / intending to",
        ("-으려고" to "어미") to "in order to / intending to",
        ("-러" to "어미") to "in order to (go/come do)",
        ("-으러" to "어미") to "in order to (go/come do)",
        ("-게" to "어미") to "so that / -ly",
        ("-도록" to "어미") to "so that / until",
        ("-거나" to "어미") to "or",
        ("-어도" to "어미") to "even if / although",
        ("-아도" to "어미") to "even if / although",
        ("-여도" to "어미") to "even if / although",
        ("-어야" to "어미") to "must / only if",
        ("-아야" to "어미") to "must / only if",
        ("-여야" to "어미") to "must / only if",
        ("-더니" to "어미") to "and then / because (observed)",
        ("-다가" to "어미") to "while doing (then switched)",
        ("-자마자" to "어미") to "as soon as",
        ("-기에" to "어미") to "because",
        ("-느라" to "어미") to "because of doing",
        ("-느라고" to "어미") to "because of doing",
        ("-는지" to "어미") to "whether / if",
        ("-은지" to "어미") to "whether / if",
        ("-ㄴ지" to "어미") to "whether / if",
        ("-ㄹ지" to "어미") to "whether / if",
        ("-을지" to "어미") to "whether / if",
        ("-다고" to "어미") to "quoting (\"that ...\")",
        ("-라고" to "어미") to "quoting (\"that ...\")",
        ("-냐고" to "어미") to "quoting a question",
        ("-자고" to "어미") to "quoting \"let's ...\"",
        ("-듯이" to "어미") to "as if / like",
        ("-므로" to "어미") to "therefore / because (formal)",
        ("-으므로" to "어미") to "therefore / because (formal)",
        ("-거든" to "어미") to "if / since",
        ("-려" to "어미") to "intending to",
        ("-으려" to "어미") to "intending to",

        // Nominalizers & adnominal modifiers (ETN / ETM)
        ("-기" to "어미") to "-ing (turns verb into noun)",
        ("-ㅁ" to "어미") to "turns verb into noun",
        ("-음" to "어미") to "turns verb into noun",
        ("-는" to "어미") to "present modifier (who / that ...)",
        ("-ㄴ" to "어미") to "past / state modifier",
        ("-은" to "어미") to "past / state modifier",
        ("-ㄹ" to "어미") to "future / prospective modifier",
        ("-을" to "어미") to "future / prospective modifier",
        ("-던" to "어미") to "recalled past modifier",

        // Auxiliary verbs / adjectives (보조 동사 / 보조 형용사)
        ("주다" to "보조") to "do for someone",
        ("드리다" to "보조") to "do for someone (humble)",
        ("있다" to "보조") to "be doing (-ing) / stay in state",
        ("보다" to "보조") to "try doing",
        ("버리다" to "보조") to "do completely (often regret/relief)",
        ("나다" to "보조") to "finish doing",
        ("놓다" to "보조") to "do and leave as is",
        ("두다" to "보조") to "do in advance / keep",
        ("지다" to "보조") to "become / get done",
        ("말다" to "보조") to "stop / don't / end up",
        ("싶다" to "보조") to "want to / seem to",
        ("않다" to "보조") to "not (negation)",
        ("못하다" to "보조") to "cannot",
        ("하다" to "보조") to "do / make / seem",
        ("가다" to "보조") to "gradually keep doing",
        ("오다" to "보조") to "have been doing up to now",
        ("내다" to "보조") to "manage to finish",
        ("대다" to "보조") to "keep doing repeatedly"
    )

    private val BOILERPLATE = Regex(
        """^(?:\([^)]+\)\s*)?""" +
            """(?:An?|The)\s+""" +
            """(?:postpositional\s+particle|predicate\s+particle|particle|""" +
            """connective\s+ending|sentence-final\s+ending|final\s+ending|""" +
            """ending\s+of\s+a\s+word|ending|suffix|prefix|expression|word)\s+""" +
            """(?:that\s+is\s+)?""" +
            """(?:used\s+to\s+(?:indicate\s+that\s+|indicate|refer\s+to|express\s+that\s+|express|describe|show|mark|ask|make)?|""" +
            """used\s+when\s+|referring\s+to\s+|indicating\s+(?:that\s+)?|""" +
            """attached\s+to\s+[^,]+,\s*)?""",
        RegexOption.IGNORE_CASE
    )

    fun concise(term: String, pos: String, unit: String, rawDefn: String): String {
        val bucket = when {
            pos == "조사" -> "조사"
            pos == "어미" || unit == "문법‧표현" -> "어미"
            pos == "보조 동사" || pos == "보조 형용사" -> "보조"
            else -> ""
        }
        if (bucket.isNotEmpty()) {
            CURATED[term to bucket]?.let { return it }
        }
        return stripBoilerplate(rawDefn)
    }

    fun stripBoilerplate(defn: String): String {
        val cleaned = BOILERPLATE.replaceFirst(defn.trim(), "").trim()
        if (cleaned.isEmpty()) return defn.trim()
        return cleaned.replaceFirstChar { it.lowercase() }
    }
}
