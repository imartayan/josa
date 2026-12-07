package com.josa.app.data

import com.josa.core.DisplayLang

class SentenceTranslator {
    val isSupported: Boolean = false

    suspend fun isReady(lang: DisplayLang): Boolean = false

    suspend fun download(lang: DisplayLang) {}

    suspend fun translate(text: String, lang: DisplayLang): String? = null

    suspend fun translateEnglishToKorean(text: String): String? = null

    fun close() {}
}
