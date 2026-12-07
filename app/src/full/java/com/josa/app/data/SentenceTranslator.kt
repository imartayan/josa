package com.josa.app.data

import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.TranslateRemoteModel
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.Translator
import com.google.mlkit.nl.translate.TranslatorOptions
import com.josa.core.DisplayLang
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext

class SentenceTranslator {

    val isSupported: Boolean = true

    private val enTranslator: Translator by lazy {
        Translation.getClient(
            TranslatorOptions.Builder()
                .setSourceLanguage(TranslateLanguage.KOREAN)
                .setTargetLanguage(TranslateLanguage.ENGLISH)
                .build()
        )
    }

    private val frTranslator: Translator by lazy {
        Translation.getClient(
            TranslatorOptions.Builder()
                .setSourceLanguage(TranslateLanguage.KOREAN)
                .setTargetLanguage(TranslateLanguage.FRENCH)
                .build()
        )
    }

    private val enToKoTranslator: Translator by lazy {
        Translation.getClient(
            TranslatorOptions.Builder()
                .setSourceLanguage(TranslateLanguage.ENGLISH)
                .setTargetLanguage(TranslateLanguage.KOREAN)
                .build()
        )
    }

    private fun targetCode(lang: DisplayLang): String =
        if (lang == DisplayLang.FR) TranslateLanguage.FRENCH else TranslateLanguage.ENGLISH

    private fun translatorFor(lang: DisplayLang): Translator =
        if (lang == DisplayLang.FR) frTranslator else enTranslator

    suspend fun isReady(lang: DisplayLang): Boolean = withContext(Dispatchers.IO) {
        runCatching {
            val mgr = RemoteModelManager.getInstance()
            val koReady = mgr.isModelDownloaded(
                TranslateRemoteModel.Builder(TranslateLanguage.KOREAN).build()
            ).await()
            val targetReady = mgr.isModelDownloaded(
                TranslateRemoteModel.Builder(targetCode(lang)).build()
            ).await()
            koReady && targetReady
        }.getOrDefault(false)
    }

    suspend fun download(lang: DisplayLang) = withContext(Dispatchers.IO) {
        val conditions = DownloadConditions.Builder().build()
        translatorFor(lang).downloadModelIfNeeded(conditions).await()
    }

    suspend fun translate(text: String, lang: DisplayLang): String? = withContext(Dispatchers.IO) {
        if (!isReady(lang)) return@withContext null
        runCatching { translatorFor(lang).translate(text).await() }.getOrNull()
    }

    suspend fun translateEnglishToKorean(text: String): String? = withContext(Dispatchers.IO) {
        if (!isReady(DisplayLang.EN)) return@withContext null
        runCatching { enToKoTranslator.translate(text).await() }.getOrNull()
    }

    fun close() {
        try { enTranslator.close() } catch (_: Exception) {}
        try { frTranslator.close() } catch (_: Exception) {}
        try { enToKoTranslator.close() } catch (_: Exception) {}
    }
}
