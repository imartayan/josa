package com.josa.app.data

import android.content.Context
import android.os.SystemClock
import com.josa.core.RawToken
import kr.pe.bab2min.Kiwi
import kr.pe.bab2min.KiwiBuilder

data class KiwiCandidate(
    val score: Float,
    val tokens: List<RawToken>
)

class KiwiEngine(context: Context) {

    private val appContext = context.applicationContext

    @Volatile
    private var kiwi: Kiwi? = null

    @Volatile
    var loadTimeMs: Long = -1L
        private set

    private fun ensureKiwi(): Kiwi {
        kiwi?.let { return it }
        synchronized(this) {
            kiwi?.let { return it }
            val start = SystemClock.elapsedRealtime()
            val provider = KiwiBuilder.StreamProvider { filename ->
                runCatching { appContext.assets.open("kiwi_model/$filename") }.getOrNull()
            }
            val instance = KiwiBuilder(
                provider,
                1,
                KiwiBuilder.BuildOption.default_,
                KiwiBuilder.ModelType.cong
            ).use { builder ->
                builder.build()
            }
            loadTimeMs = SystemClock.elapsedRealtime() - start
            kiwi = instance
            return instance
        }
    }

    fun warmUp(): Long {
        ensureKiwi()
        return loadTimeMs
    }

    fun splitIntoSents(text: String): List<String> {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return emptyList()
        val instance = ensureKiwi()
        val sents = instance.splitIntoSents(trimmed, Kiwi.Match.allWithNormalizing)
            .map { it.text.trim() }
            .filter { it.isNotEmpty() }
        return sents.ifEmpty { listOf(trimmed) }
    }

    fun analyze(text: String, topN: Int = 2): List<KiwiCandidate> {
        val instance = ensureKiwi()
        val option = Kiwi.AnalyzeOption(Kiwi.Match.allWithNormalizing)
        val results = instance.analyze(text, topN, option)
        return results.map { res ->
            KiwiCandidate(
                score = res.score,
                tokens = res.tokens.map { t ->
                    RawToken(
                        form = t.form,
                        tag = Kiwi.POSTag.toString(t.tag),
                        wordPosition = t.wordPosition,
                        start = t.position,
                        length = t.length.toInt()
                    )
                }
            )
        }
    }

    fun close() {
        synchronized(this) {
            try { kiwi?.close() } catch (_: Exception) {}
            kiwi = null
        }
    }
}
