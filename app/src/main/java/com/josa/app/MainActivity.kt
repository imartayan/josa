package com.josa.app

import android.app.Activity
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.speech.RecognizerIntent
import android.speech.tts.TextToSpeech
import android.util.Log
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.HelpOutline
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.ChevronLeft
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.ContentPaste
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material.icons.filled.Translate
import androidx.compose.material.icons.outlined.CloudDownload
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.josa.app.data.HistoryItem
import com.josa.app.data.HistoryStore
import com.josa.app.data.KiwiEngine
import com.josa.app.data.KrDictDatabase
import com.josa.app.data.SentenceTranslator
import com.josa.core.BreakdownResult
import com.josa.core.DictDetail
import com.josa.core.DictRelation
import com.josa.core.DictSummary
import com.josa.core.DisplayLang
import com.josa.core.MappedPiece
import com.josa.core.MatchedPattern
import com.josa.core.PieceRole
import com.josa.core.SentenceBreakdown
import com.josa.core.WordGroup
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val SAMPLE_SENTENCES = listOf(
    "친구한테 저녁을 만들어 줬는데 너무 맛있었어요.",
    "한국어를 열심히 공부하고 있어요.",
    "주말에 친구를 만났어요. 같이 저녁을 먹었는데 정말 맛있었어요. 다음 주에도 또 만나고 싶어요."
)
private val SAMPLE_EN_SENTENCES = listOf(
    "I ate kimchi stew with a friend yesterday.",
    "Where is the nearest subway station?",
    "I want to study Korean every day."
)
private val SAMPLE_KEYS = SAMPLE_SENTENCES.map(HistoryStore::normKey).toSet()
private val SAMPLE_EN_KEYS = SAMPLE_EN_SENTENCES.map(HistoryStore::normKey).toSet()

private enum class InputLang { KO, EN }

private fun containsHangul(text: String): Boolean =
    text.any { it in '\uAC00'..'\uD7A3' || it in '\u3131'..'\u318E' || it in '\u1100'..'\u11FF' }

private fun containsLatin(text: String): Boolean =
    text.any { it in 'A'..'Z' || it in 'a'..'z' }

private sealed interface PopupPage {
    data class Detail(
        val detail: DictDetail,
        val homonyms: List<DictSummary> = emptyList()
    ) : PopupPage
    data class Example(val sentence: String, val result: BreakdownResult, val wordIdx: Int = 0) : PopupPage
}

private val JosaColors = lightColorScheme(
    primary = Color(0xFF1A4B7C),
    secondary = Color(0xFF2E7D32),
    surface = Color(0xFFFFFFFF),
    background = Color(0xFFF6F7FB)
)

class MainActivity : ComponentActivity() {

    private lateinit var kiwi: KiwiEngine
    private lateinit var dict: KrDictDatabase
    private lateinit var translator: SentenceTranslator
    private lateinit var history: HistoryStore
    private lateinit var speaker: KoreanSpeaker
    private val incomingText = mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        kiwi = KiwiEngine(this)
        dict = KrDictDatabase(this)
        translator = SentenceTranslator()
        history = HistoryStore(File(filesDir, "history.json"))
        speaker = KoreanSpeaker(this)
        incomingText.value = extractTextFromIntent(intent)

        val prefs = getSharedPreferences("josa_prefs", Context.MODE_PRIVATE)
        val initialLang = if (prefs.getString("lang", "en") == "fr") {
            DisplayLang.FR
        } else {
            DisplayLang.EN
        }

        setContent {
            MaterialTheme(colorScheme = JosaColors) {
                JosaApp(
                    kiwi = kiwi,
                    dict = dict,
                    translator = translator,
                    history = history,
                    speaker = speaker,
                    initialLang = initialLang,
                    incomingText = incomingText.value,
                    onConsumeIncoming = { incomingText.value = null },
                    onSaveLang = { lang ->
                        prefs.edit().putString("lang", lang.code).apply()
                    }
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        extractTextFromIntent(intent)?.let { incomingText.value = it }
    }

    override fun onDestroy() {
        super.onDestroy()
        kiwi.close()
        dict.close()
        translator.close()
        speaker.close()
    }

    private fun extractTextFromIntent(intent: Intent?): String? {
        if (intent == null) return null
        return when (intent.action) {
            Intent.ACTION_SEND -> intent.getStringExtra(Intent.EXTRA_TEXT)?.trim()
            Intent.ACTION_PROCESS_TEXT ->
                intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()?.trim()
            Intent.ACTION_VIEW -> intent.data?.getQueryParameter("q")?.trim()
            else -> null
        }?.takeIf { it.isNotEmpty() }
    }
}

private class KoreanSpeaker(context: Context) {
    private var tts: TextToSpeech? = null
    private var ready = false

    init {
        tts = TextToSpeech(context.applicationContext) { status ->
            if (status == TextToSpeech.SUCCESS) {
                val res = tts?.setLanguage(Locale.KOREAN)
                ready = res != null &&
                    res != TextToSpeech.LANG_MISSING_DATA &&
                    res != TextToSpeech.LANG_NOT_SUPPORTED
            }
        }
    }

    fun speak(text: String, slow: Boolean = false): Boolean {
        val clean = text.trim().trim('-')
        val engine = tts ?: return false
        if (!ready || clean.isEmpty()) return false
        engine.setSpeechRate(if (slow) 0.72f else 1.0f)
        engine.speak(clean, TextToSpeech.QUEUE_FLUSH, null, "josa")
        return true
    }

    fun close() {
        tts?.stop()
        tts?.shutdown()
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun JosaApp(
    kiwi: KiwiEngine,
    dict: KrDictDatabase,
    translator: SentenceTranslator,
    history: HistoryStore,
    speaker: KoreanSpeaker,
    initialLang: DisplayLang,
    incomingText: String?,
    onConsumeIncoming: () -> Unit,
    onSaveLang: (DisplayLang) -> Unit
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    var lang by remember { mutableStateOf(initialLang) }
    var hasFrench by remember { mutableStateOf(false) }
    var inputLang by remember { mutableStateOf(InputLang.KO) }
    var input by remember { mutableStateOf(SAMPLE_SENTENCES.first()) }
    var examplesExpanded by remember { mutableStateOf(false) }
    var engineStatus by remember { mutableStateOf("Loading Kiwi & KRDict…") }
    var engineReady by remember { mutableStateOf(false) }
    var isAnalyzing by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    var sentences by remember { mutableStateOf<List<String>>(emptyList()) }
    var activeSentenceIdx by remember { mutableIntStateOf(0) }
    var candidateBreakdowns by remember { mutableStateOf<List<BreakdownResult>>(emptyList()) }
    var selectedCandidate by remember { mutableIntStateOf(0) }
    var selectedWordIdx by remember { mutableIntStateOf(0) }
    var analyzedSentence by remember { mutableStateOf("") }

    var translationReady by remember { mutableStateOf(false) }
    var enToKoReady by remember { mutableStateOf(false) }
    var isDownloadingTranslation by remember { mutableStateOf(false) }
    var translationText by remember { mutableStateOf<String?>(null) }
    var translationExpanded by remember { mutableStateOf(false) }

    var popupStack by remember { mutableStateOf<List<PopupPage>>(emptyList()) }
    var historyItems by remember { mutableStateOf<List<HistoryItem>>(emptyList()) }
    var showHistory by remember { mutableStateOf(false) }
    var showHelp by remember { mutableStateOf(false) }
    var historyMessage by remember { mutableStateOf<String?>(null) }

    val exportLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("application/json")
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            val res = runCatching {
                val json = HistoryStore.toJson(historyItems)
                withContext(Dispatchers.IO) {
                    context.contentResolver.openOutputStream(uri)?.use { out ->
                        out.write(json.toByteArray(Charsets.UTF_8))
                    } ?: error("Could not open output file")
                }
            }
            historyMessage = res.fold(
                onSuccess = { "Exported ${historyItems.size} entries" },
                onFailure = { "Export failed: ${it.message}" }
            )
        }
    }

    val importLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            val res = runCatching {
                withContext(Dispatchers.IO) {
                    val json = context.contentResolver.openInputStream(uri)?.bufferedReader()
                        ?.use { it.readText() } ?: error("Could not read file")
                    history.importJson(json)
                }
            }
            res.onSuccess { (merged, count) ->
                historyItems = merged
                historyMessage = "Imported $count entries"
            }.onFailure { err ->
                historyMessage = "Import failed: ${err.message}"
            }
        }
    }

    fun speakKorean(text: String, slow: Boolean = false) {
        if (!speaker.speak(text, slow)) {
            errorMessage = "Korean TTS voice not available in Android system settings"
        }
    }

    fun openEntry(
        summary: DictSummary,
        homonyms: List<DictSummary> = emptyList(),
        push: Boolean = false
    ) {
        scope.launch {
            val loaded = withContext(Dispatchers.IO) { dict.loadDetail(summary) }
            val page = PopupPage.Detail(loaded, homonyms)
            popupStack = if (push) popupStack + page else listOf(page)
        }
    }

    fun switchHomonym(summary: DictSummary, homonyms: List<DictSummary>) {
        scope.launch {
            val loaded = withContext(Dispatchers.IO) { dict.loadDetail(summary) }
            val top = popupStack.lastOrNull()
            if (top is PopupPage.Detail) {
                popupStack = popupStack.dropLast(1) + PopupPage.Detail(loaded, homonyms)
            }
        }
    }

    fun pushEntryById(entryId: Long) {
        scope.launch {
            val loaded = withContext(Dispatchers.IO) { dict.loadDetailById(entryId) } ?: return@launch
            val top = popupStack.lastOrNull()
            if (top is PopupPage.Detail && top.detail.summary.id == loaded.summary.id) return@launch
            popupStack = popupStack + PopupPage.Detail(loaded)
        }
    }

    fun pushExamplePopup(ex: String) {
        val clean = ex.trim()
        if (clean.isEmpty() || !engineReady) return
        scope.launch {
            val result = runCatching {
                withContext(Dispatchers.Default) {
                    val tokens = kiwi.analyze(clean, topN = 1).firstOrNull()?.tokens.orEmpty()
                    SentenceBreakdown.analyzeFull(clean, tokens, dict)
                }
            }.getOrNull() ?: return@launch
            popupStack = popupStack + PopupPage.Example(clean, result, 0)
        }
    }

    fun analyzeSingleSentence(sentence: String) {
        isAnalyzing = true
        errorMessage = null
        scope.launch {
            val outcome = runCatching {
                withContext(Dispatchers.Default) {
                    val candidates = kiwi.analyze(sentence, topN = 2)
                    val topScore = candidates.firstOrNull()?.score ?: 0f
                    candidates
                        .filterIndexed { idx, cand -> idx == 0 || topScore - cand.score <= 3.0f }
                        .map { cand ->
                            SentenceBreakdown.analyzeFull(sentence, cand.tokens, dict)
                        }
                        .distinctBy { res ->
                            res.words.flatMap { g -> g.pieces.map { "${it.form}=${it.entry?.term ?: it.form}" } }
                        }
                }
            }
            outcome.onSuccess { breakdowns ->
                candidateBreakdowns = breakdowns
                selectedCandidate = 0
                selectedWordIdx = 0
                analyzedSentence = sentence
                translationExpanded = false
                val summary = breakdowns.firstOrNull()?.words.orEmpty()
                    .flatMap { g -> g.pieces }
                    .joinToString(" | ") { "${it.form}->${it.entry?.term ?: "MISS"}" }
                Log.i("Josa", "Analyzed (${breakdowns.size} splits): $summary")
                translationText = translator.translate(sentence, lang)
            }.onFailure { err ->
                Log.e("Josa", "Analysis failed", err)
                errorMessage = err.message ?: "Analysis failed"
            }
            isAnalyzing = false
        }
    }

    fun runAnalysis(text: String, recordHistory: Boolean = true) {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) {
            sentences = emptyList()
            activeSentenceIdx = 0
            candidateBreakdowns = emptyList()
            selectedWordIdx = 0
            analyzedSentence = ""
            translationText = null
            return
        }
        val shouldTranslateEn = translator.isSupported &&
            !containsHangul(trimmed) &&
            (inputLang == InputLang.EN || containsLatin(trimmed))

        isAnalyzing = true
        errorMessage = null
        scope.launch {
            val koreanText = if (shouldTranslateEn) {
                if (!enToKoReady) {
                    isDownloadingTranslation = true
                    val dlOutcome = runCatching { translator.download(DisplayLang.EN) }
                    isDownloadingTranslation = false
                    if (dlOutcome.isFailure) {
                        errorMessage = "Offline translation pack download failed: ${dlOutcome.exceptionOrNull()?.message}"
                        isAnalyzing = false
                        return@launch
                    }
                    enToKoReady = true
                    if (lang == DisplayLang.EN) translationReady = true
                }
                val translated = translator.translateEnglishToKorean(trimmed)?.trim()
                if (translated.isNullOrEmpty()) {
                    errorMessage = "Could not translate English to Korean"
                    isAnalyzing = false
                    return@launch
                }
                translated
            } else {
                trimmed
            }

            val splitOutcome = runCatching {
                withContext(Dispatchers.Default) {
                    kiwi.splitIntoSents(koreanText)
                }
            }
            splitOutcome.onSuccess { split ->
                if (recordHistory &&
                    HistoryStore.normKey(trimmed) !in SAMPLE_KEYS &&
                    HistoryStore.normKey(trimmed) !in SAMPLE_EN_KEYS
                ) {
                    historyItems = withContext(Dispatchers.IO) { history.record(koreanText) }
                }
                sentences = split
                activeSentenceIdx = 0
                analyzeSingleSentence(split.first())
            }.onFailure { err ->
                errorMessage = err.message ?: "Sentence split failed"
                isAnalyzing = false
            }
        }
    }

    val speechLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode != Activity.RESULT_OK) return@rememberLauncherForActivityResult
        val spoken = result.data
            ?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
            ?.firstOrNull()
            ?.trim()
            .orEmpty()
        if (spoken.isNotEmpty()) {
            input = spoken
            if (engineReady) runAnalysis(spoken)
        }
    }

    LaunchedEffect(Unit) {
        val warmOutcome = runCatching {
            withContext(Dispatchers.IO) {
                val savedHistory = history.load()
                dict.warmUp()
                val fr = dict.hasFrench()
                val ms = kiwi.warmUp()
                Triple(fr, ms, savedHistory)
            }
        }
        warmOutcome.onSuccess { (fr, ms, savedHistory) ->
            historyItems = savedHistory
            hasFrench = fr
            if (!fr) lang = DisplayLang.EN
            engineReady = true
            engineStatus = "Offline ready (Kiwi ${ms} ms)"
            Log.i("Josa", "Engine ready: Kiwi loaded in ${ms} ms (hasFrench=$fr)")
            translationReady = translator.isReady(lang)
            enToKoReady = translator.isReady(DisplayLang.EN)
            runAnalysis(input, recordHistory = HistoryStore.normKey(input) !in SAMPLE_KEYS)
        }.onFailure { err ->
            Log.e("Josa", "Engine init failed", err)
            engineStatus = "Init failed: ${err.message}"
            errorMessage = err.message
        }
    }

    LaunchedEffect(lang, engineReady) {
        if (!engineReady) return@LaunchedEffect
        translationReady = translator.isReady(lang)
        if (analyzedSentence.isNotEmpty()) {
            translationText = translator.translate(analyzedSentence, lang)
        }
    }

    LaunchedEffect(incomingText, engineReady) {
        if (incomingText != null) {
            input = incomingText
            onConsumeIncoming()
            if (engineReady) runAnalysis(incomingText)
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text("Josa 조사", fontWeight = FontWeight.Bold)
                        Text(
                            text = engineStatus,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                },
                actions = {
                    if (hasFrench) {
                        Row(
                            modifier = Modifier.padding(end = 4.dp),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            DisplayLang.entries.forEach { option ->
                                FilterChip(
                                    selected = lang == option,
                                    onClick = {
                                        lang = option
                                        onSaveLang(option)
                                    },
                                    label = { Text(option.label) }
                                )
                            }
                        }
                    }
                    IconButton(onClick = {
                        historyMessage = null
                        showHistory = true
                    }) {
                        Icon(Icons.Default.History, contentDescription = "History")
                    }
                    IconButton(onClick = { showHelp = true }) {
                        Icon(Icons.AutoMirrored.Filled.HelpOutline, contentDescription = "Help")
                    }
                }
            )
        }
    ) { innerPadding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        if (translator.isSupported) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(bottom = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                InputLangToggle(
                                    selected = inputLang,
                                    onSelect = { next ->
                                        if (next != inputLang) {
                                            val key = HistoryStore.normKey(input.trim())
                                            if (next == InputLang.EN && key in SAMPLE_KEYS) input = ""
                                            if (next == InputLang.KO && key in SAMPLE_EN_KEYS) input = ""
                                            inputLang = next
                                        }
                                    }
                                )
                                if (!enToKoReady || isDownloadingTranslation) {
                                    IconButton(
                                        enabled = !isDownloadingTranslation,
                                        onClick = {
                                            isDownloadingTranslation = true
                                            scope.launch {
                                                val ok = runCatching { translator.download(DisplayLang.EN) }.isSuccess
                                                if (ok) {
                                                    enToKoReady = true
                                                    if (lang == DisplayLang.EN) {
                                                        translationReady = true
                                                        if (analyzedSentence.isNotEmpty()) {
                                                            translationText = translator.translate(analyzedSentence, lang)
                                                        }
                                                    }
                                                }
                                                isDownloadingTranslation = false
                                                Toast.makeText(
                                                    context,
                                                    if (ok) "Offline translation ready" else "Download failed — check internet connection",
                                                    Toast.LENGTH_SHORT
                                                ).show()
                                            }
                                        },
                                        modifier = Modifier.size(28.dp)
                                    ) {
                                        if (isDownloadingTranslation) {
                                            CircularProgressIndicator(
                                                modifier = Modifier.size(16.dp),
                                                strokeWidth = 2.dp,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                            )
                                        } else {
                                            Icon(
                                                Icons.Outlined.CloudDownload,
                                                contentDescription = "Download offline translation pack",
                                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                                modifier = Modifier.size(18.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                        OutlinedTextField(
                            value = input,
                            onValueChange = { input = it },
                            modifier = Modifier.fillMaxWidth(),
                            placeholder = {
                                Text(
                                    if (inputLang == InputLang.EN) {
                                        "Type or speak English…"
                                    } else {
                                        "Paste a Korean sentence…"
                                    }
                                )
                            },
                            maxLines = 4,
                            trailingIcon = {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    IconButton(
                                        onClick = {
                                            val speechLocale = if (inputLang == InputLang.EN) "en-US" else "ko-KR"
                                            val speechPrompt = if (inputLang == InputLang.EN) "Speak English…" else "Speak Korean…"
                                            val speechIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                                                putExtra(
                                                    RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                                                    RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                                                )
                                                putExtra(RecognizerIntent.EXTRA_LANGUAGE, speechLocale)
                                                putExtra(RecognizerIntent.EXTRA_PROMPT, speechPrompt)
                                            }
                                            runCatching { speechLauncher.launch(speechIntent) }
                                                .onFailure { errorMessage = "No speech recognizer available on this device" }
                                        },
                                        modifier = Modifier.size(36.dp)
                                    ) {
                                        Icon(
                                            Icons.Default.Mic,
                                            contentDescription = if (inputLang == InputLang.EN) "Speak English" else "Speak Korean"
                                        )
                                    }
                                    if (input.isNotEmpty()) {
                                        IconButton(
                                            onClick = { input = "" },
                                            modifier = Modifier.size(36.dp)
                                        ) {
                                            Icon(Icons.Default.Clear, contentDescription = "Clear")
                                        }
                                    }
                                }
                            }
                        )
                        Spacer(Modifier.height(8.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            val activeSamples = if (inputLang == InputLang.EN) SAMPLE_EN_SENTENCES else SAMPLE_SENTENCES
                            Box {
                                OutlinedButton(
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                    onClick = { examplesExpanded = true }
                                ) {
                                    Text("Examples")
                                    Icon(Icons.Default.ArrowDropDown, null, Modifier.size(18.dp))
                                }
                                DropdownMenu(
                                    expanded = examplesExpanded,
                                    onDismissRequest = { examplesExpanded = false }
                                ) {
                                    activeSamples.forEach { sample ->
                                        DropdownMenuItem(
                                            text = {
                                                Text(
                                                    sample,
                                                    maxLines = 2,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                            },
                                            onClick = {
                                                examplesExpanded = false
                                                input = sample
                                                if (engineReady) runAnalysis(sample, recordHistory = false)
                                            }
                                        )
                                    }
                                }
                            }
                            OutlinedButton(
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                onClick = {
                                    val cm = context.getSystemService(ClipboardManager::class.java)
                                    val pasted = cm?.primaryClip?.getItemAt(0)
                                        ?.coerceToText(context)?.toString()?.trim().orEmpty()
                                    if (pasted.isNotEmpty()) {
                                        input = pasted
                                        if (engineReady) runAnalysis(pasted)
                                    }
                                }
                            ) {
                                Icon(Icons.Default.ContentPaste, null, Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Paste")
                            }
                            Spacer(Modifier.weight(1f))
                            Button(
                                enabled = engineReady && !isAnalyzing && !isDownloadingTranslation && input.isNotBlank(),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                                onClick = { runAnalysis(input) }
                            ) {
                                if (isAnalyzing || isDownloadingTranslation) {
                                    CircularProgressIndicator(
                                        modifier = Modifier.size(16.dp),
                                        strokeWidth = 2.dp,
                                        color = LocalContentColor.current
                                    )
                                } else {
                                    Icon(
                                        if (inputLang == InputLang.EN) Icons.Default.Translate else Icons.Default.Search,
                                        null,
                                        Modifier.size(16.dp)
                                    )
                                }
                                Spacer(Modifier.width(4.dp))
                                Text(if (inputLang == InputLang.EN) "Translate" else "Break down")
                            }
                        }
                    }
                }
            }

            if (errorMessage != null) {
                item {
                    Surface(
                        color = MaterialTheme.colorScheme.errorContainer,
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Text(
                            text = errorMessage!!,
                            color = MaterialTheme.colorScheme.onErrorContainer,
                            modifier = Modifier.padding(12.dp)
                        )
                    }
                }
            }

            if (sentences.size > 1) {
                item {
                    SentencesCard(
                        sentences = sentences,
                        activeIdx = activeSentenceIdx,
                        onSelect = { idx ->
                            activeSentenceIdx = idx
                            analyzeSingleSentence(sentences[idx])
                        }
                    )
                }
            }

            if (candidateBreakdowns.size > 1) {
                item {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            "Split:",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        candidateBreakdowns.indices.forEach { idx ->
                            FilterChip(
                                selected = selectedCandidate == idx,
                                onClick = {
                                    selectedCandidate = idx
                                    selectedWordIdx = 0
                                },
                                label = { Text(if (idx == 0) "Primary" else "Alt $idx") }
                            )
                        }
                    }
                }
            }

            val currentResult = candidateBreakdowns.getOrNull(selectedCandidate)
            val currentGroups = currentResult?.words.orEmpty()
            val safeWordIdx = selectedWordIdx.coerceIn(0, (currentGroups.size - 1).coerceAtLeast(0))

            if (analyzedSentence.isNotEmpty() && currentGroups.isNotEmpty()) {
                item {
                    HighlightedSentenceCard(
                        sentence = analyzedSentence,
                        groups = currentGroups,
                        selectedWordIdx = safeWordIdx,
                        onSelectWord = { selectedWordIdx = it },
                        onSpeak = { slow -> speakKorean(analyzedSentence, slow) }
                    )
                }

                item {
                    val activeGroup = currentGroups[safeWordIdx]
                    val prefix = "${activeGroup.wordPosition}:"
                    val wordPatterns = currentResult?.patterns.orEmpty()
                        .filter { pat -> pat.pieceKeys.any { it.startsWith(prefix) } }
                    WordInspectorCard(
                        group = activeGroup,
                        wordIndex = safeWordIdx,
                        totalWords = currentGroups.size,
                        patterns = wordPatterns,
                        lang = lang,
                        onPrevWord = { if (safeWordIdx > 0) selectedWordIdx = safeWordIdx - 1 },
                        onNextWord = { if (safeWordIdx < currentGroups.lastIndex) selectedWordIdx = safeWordIdx + 1 },
                        onSpeakWord = { speakKorean(activeGroup.surface) },
                        onTapEntry = { entry, homonyms -> openEntry(entry, homonyms, push = false) }
                    )
                }
            }

            if (analyzedSentence.isNotEmpty() && translator.isSupported) {
                item {
                    TranslationCard(
                        ready = translationReady,
                        downloading = isDownloadingTranslation,
                        expanded = translationExpanded,
                        translation = translationText,
                        onToggle = { translationExpanded = !translationExpanded },
                        onOpenPapago = {
                            val url = "https://papago.naver.com/?sk=ko&tk=${lang.code}&st=${Uri.encode(analyzedSentence)}"
                            try {
                                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                            } catch (_: Exception) {}
                        },
                        onDownload = {
                            if (isDownloadingTranslation) return@TranslationCard
                            isDownloadingTranslation = true
                            scope.launch {
                                runCatching { translator.download(lang) }
                                    .onSuccess {
                                        translationReady = true
                                        if (lang == DisplayLang.EN) enToKoReady = true
                                        translationText = translator.translate(analyzedSentence, lang)
                                    }
                                    .onFailure { err ->
                                        errorMessage = "Translation pack download failed: ${err.message}"
                                    }
                                isDownloadingTranslation = false
                            }
                        }
                    )
                }
            }
        }
    }

    val activePopup = popupStack.lastOrNull()
    if (activePopup != null) {
        JosaPopupDialog(
            onDismissRequest = { popupStack = emptyList() },
            backgroundColor = if (activePopup is PopupPage.Example) {
                MaterialTheme.colorScheme.background
            } else {
                MaterialTheme.colorScheme.surface
            }
        ) {
            val canGoBack = popupStack.size > 1
            val onBack = { popupStack = popupStack.dropLast(1) }
            val onClose = { popupStack = emptyList() }
            when (activePopup) {
                is PopupPage.Detail -> {
                    EntryDetailPopup(
                        detail = activePopup.detail,
                        homonyms = activePopup.homonyms,
                        lang = lang,
                        canGoBack = canGoBack,
                        onBack = onBack,
                        onClose = onClose,
                        onSpeak = { speakKorean(activePopup.detail.summary.term) },
                        onSelectEntry = ::pushEntryById,
                        onSelectHomonym = { switchHomonym(it, activePopup.homonyms) },
                        onFindByHanja = { ch ->
                            withContext(Dispatchers.IO) { dict.findByHanja(ch, 15) }
                        },
                        onSelectExample = ::pushExamplePopup
                    )
                }
                is PopupPage.Example -> {
                    val exGroups = activePopup.result.words
                    val exSafeIdx = activePopup.wordIdx.coerceIn(0, (exGroups.size - 1).coerceAtLeast(0))
                    val updateWordIdx: (Int) -> Unit = { nextIdx ->
                        popupStack = popupStack.dropLast(1) + activePopup.copy(wordIdx = nextIdx)
                    }
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .verticalScroll(rememberScrollState())
                            .padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                if (canGoBack) {
                                    IconButton(
                                        onClick = onBack,
                                        modifier = Modifier.size(32.dp)
                                    ) {
                                        Icon(
                                            Icons.AutoMirrored.Filled.ArrowBack,
                                            contentDescription = "Back",
                                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                            modifier = Modifier.size(20.dp)
                                        )
                                    }
                                }
                                Text(
                                    text = "Example breakdown",
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                            IconButton(
                                onClick = onClose,
                                modifier = Modifier.size(32.dp)
                            ) {
                                Icon(Icons.Default.Clear, contentDescription = "Close")
                            }
                        }
                        if (exGroups.isNotEmpty()) {
                            HighlightedSentenceCard(
                                sentence = activePopup.sentence,
                                groups = exGroups,
                                selectedWordIdx = exSafeIdx,
                                onSelectWord = updateWordIdx,
                                onSpeak = { slow -> speakKorean(activePopup.sentence, slow) }
                            )
                            val exGroup = exGroups[exSafeIdx]
                            val exPrefix = "${exGroup.wordPosition}:"
                            val exPatterns = activePopup.result.patterns.filter { pat ->
                                pat.pieceKeys.any { it.startsWith(exPrefix) }
                            }
                            WordInspectorCard(
                                group = exGroup,
                                wordIndex = exSafeIdx,
                                totalWords = exGroups.size,
                                patterns = exPatterns,
                                lang = lang,
                                onPrevWord = { if (exSafeIdx > 0) updateWordIdx(exSafeIdx - 1) },
                                onNextWord = { if (exSafeIdx < exGroups.lastIndex) updateWordIdx(exSafeIdx + 1) },
                                onSpeakWord = { speakKorean(exGroup.surface) },
                                onTapEntry = { entry, homonyms -> openEntry(entry, homonyms, push = true) }
                            )
                        }
                    }
                }
            }
        }
    }

    if (showHistory) {
        JosaPopupDialog(
            onDismissRequest = { showHistory = false }
        ) {
            HistoryPopup(
                items = historyItems,
                statusMessage = historyMessage,
                onClose = { showHistory = false },
                onSelect = { item ->
                    showHistory = false
                    input = item.text
                    if (engineReady) runAnalysis(item.text, recordHistory = false)
                },
                onToggleStar = { item ->
                    scope.launch {
                        historyItems = withContext(Dispatchers.IO) { history.toggleStar(item.text) }
                    }
                },
                onDelete = { item ->
                    scope.launch {
                        historyItems = withContext(Dispatchers.IO) { history.delete(item.text) }
                    }
                },
                onClearUnstarred = {
                    scope.launch {
                        historyItems = withContext(Dispatchers.IO) { history.clearUnstarred() }
                        historyMessage = "Cleared unstarred entries"
                    }
                },
                onExport = { exportLauncher.launch("josa-history.json") },
                onImport = { importLauncher.launch(arrayOf("application/json", "*/*")) }
            )
        }
    }

    if (showHelp) {
        AlertDialog(
            onDismissRequest = { showHelp = false },
            title = { Text("Help") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = "Audio & voice input",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.primary
                    )
                    Text(
                        text = "Pronunciation and the Korean mic button use Android's system speech engine offline. Install or switch Korean voices in Android's Text-to-speech settings.",
                        style = MaterialTheme.typography.bodySmall
                    )
                    OutlinedButton(
                        onClick = {
                            try {
                                context.startActivity(Intent("com.android.settings.TTS_SETTINGS"))
                            } catch (_: Exception) {
                                try {
                                    context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                                } catch (_: Exception) {}
                            }
                        }
                    ) {
                        Text("Open Android TTS settings")
                    }
                    Text(
                        text = "Offline & data",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.primary
                    )
                    Text(
                        text = "Everything runs offline on device using Kiwi and KRDict (National Institute of Korean Language, CC BY-SA 2.0 KR). History exports and imports as JSON compatible with the web app.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        listOf(
                            "GitHub" to "https://github.com/imartayan/josa",
                            "Kiwi" to "https://github.com/bab2min/Kiwi",
                            "KRDict" to "https://krdict.korean.go.kr"
                        ).forEach { (label, url) ->
                            Text(
                                text = label,
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.clickable {
                                    try {
                                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                                    } catch (_: Exception) {}
                                }
                            )
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showHelp = false }) {
                    Text("Close")
                }
            }
        )
    }
}

@Composable
private fun SentencesCard(
    sentences: List<String>,
    activeIdx: Int,
    onSelect: (Int) -> Unit
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "Sentences (${activeIdx + 1} / ${sentences.size})",
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.primary
                )
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedButton(
                        enabled = activeIdx > 0,
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp),
                        onClick = { onSelect(activeIdx - 1) }
                    ) { Text("Prev") }
                    OutlinedButton(
                        enabled = activeIdx < sentences.lastIndex,
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp),
                        onClick = { onSelect(activeIdx + 1) }
                    ) { Text("Next") }
                }
            }
            Spacer(Modifier.height(6.dp))
            sentences.forEachIndexed { idx, sent ->
                val isActive = idx == activeIdx
                Surface(
                    color = if (isActive) Color(0xFFEEF4FC) else Color.Transparent,
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onSelect(idx) }
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.Top
                    ) {
                        Text(
                            text = "${idx + 1}.",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.width(20.dp)
                        )
                        Text(
                            text = sent,
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = if (isActive) FontWeight.Medium else FontWeight.Normal
                        )
                    }
                }
            }
        }
    }
}

private data class HighlightSeg(
    val start: Int,
    val end: Int,
    val wordIdx: Int,
    val pieces: MutableList<MappedPiece>
)

private data class WordRun(
    val wordIdx: Int,
    val items: MutableList<Any> // String (punct) or HighlightSeg
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HighlightedSentenceCard(
    sentence: String,
    groups: List<WordGroup>,
    selectedWordIdx: Int,
    onSelectWord: (Int) -> Unit,
    onSpeak: (Boolean) -> Unit
) {
    val wordRuns = remember(sentence, groups) {
        val raw = groups.flatMapIndexed { wordIdx, g ->
            g.pieces.mapNotNull { p ->
                val s = p.start.coerceIn(0, sentence.length)
                val e = (p.start + p.length).coerceIn(s, sentence.length)
                if (e > s) Triple(s, e, wordIdx to p) else null
            }
        }.sortedWith(compareBy<Triple<Int, Int, Pair<Int, MappedPiece>>> { it.first }.thenByDescending { it.second })

        val segments = mutableListOf<HighlightSeg>()
        for ((s, e, pair) in raw) {
            val (wordIdx, p) = pair
            val prev = segments.lastOrNull()
            if (prev != null && s < prev.end) {
                segments[segments.lastIndex] = prev.copy(end = maxOf(prev.end, e)).also { it.pieces.add(p) }
            } else {
                segments += HighlightSeg(s, e, wordIdx, mutableListOf(p))
            }
        }

        val runs = mutableListOf<WordRun>()
        var current: WordRun? = null
        fun flush() {
            current?.takeIf { it.items.isNotEmpty() }?.let { runs += it }
            current = null
        }
        fun ensureRun(wordIdx: Int): WordRun {
            val cur = current
            if (cur == null || (wordIdx >= 0 && cur.wordIdx >= 0 && cur.wordIdx != wordIdx)) {
                flush()
                return WordRun(wordIdx, mutableListOf()).also { current = it }
            }
            if (wordIdx >= 0 && cur.wordIdx < 0) {
                return cur.copy(wordIdx = wordIdx).also { current = it }
            }
            return cur
        }
        fun addPlain(txt: String) {
            var buf = StringBuilder()
            for (ch in txt) {
                if (ch.isWhitespace()) {
                    if (buf.isNotEmpty()) {
                        ensureRun(-1).items += buf.toString()
                        buf = StringBuilder()
                    }
                    flush()
                } else {
                    buf.append(ch)
                }
            }
            if (buf.isNotEmpty()) ensureRun(-1).items += buf.toString()
        }

        var cursor = 0
        for (seg in segments) {
            if (seg.start > cursor) addPlain(sentence.substring(cursor, seg.start))
            ensureRun(seg.wordIdx).items += seg
            cursor = seg.end
        }
        if (cursor < sentence.length) addPlain(sentence.substring(cursor))
        flush()
        runs
    }

    val presentRoles = remember(groups) {
        groups.flatMap { it.pieces }.map { it.role }.toSet()
    }

    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                wordRuns.forEach { run ->
                    val isSelected = run.wordIdx >= 0 && run.wordIdx == selectedWordIdx
                    val segsInRun = run.items.filterIsInstance<HighlightSeg>()
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(7.dp))
                            .then(
                                if (isSelected) {
                                    Modifier
                                        .background(Color(0xFFEEF4FC))
                                        .border(1.5.dp, Color(0xFF93C5FD), RoundedCornerShape(7.dp))
                                } else {
                                    Modifier
                                }
                            )
                            .clickable(enabled = run.wordIdx >= 0) {
                                if (run.wordIdx >= 0) onSelectWord(run.wordIdx)
                            }
                            .padding(horizontal = 4.dp, vertical = 3.dp),
                        verticalAlignment = Alignment.Bottom
                    ) {
                        var segIdx = 0
                        run.items.forEach { item ->
                            when (item) {
                                is String -> Text(
                                    text = item,
                                    style = MaterialTheme.typography.titleLarge,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(bottom = 5.dp)
                                )
                                is HighlightSeg -> {
                                    val isFirst = segIdx == 0
                                    val isLast = segIdx == segsInRun.lastIndex
                                    segIdx += 1
                                    val primary = item.pieces.first()
                                    val second = item.pieces.last()
                                    val isFused = item.pieces.size > 1 && second.role != primary.role
                                    val c1 = roleUnderlineColor(primary.role)
                                    val c2 = roleUnderlineColor(second.role)

                                    Box(
                                        modifier = Modifier
                                            .drawBehind {
                                                val barH = 6.dp.toPx()
                                                val radius = 3.dp.toPx()
                                                val top = size.height - barH
                                                val rect = Rect(0f, top, size.width, size.height)
                                                val leftR = if (isFirst) CornerRadius(radius, radius) else CornerRadius.Zero
                                                val rightR = if (isLast) CornerRadius(radius, radius) else CornerRadius.Zero
                                                val barPath = Path().apply {
                                                    addRoundRect(
                                                        RoundRect(
                                                            rect = rect,
                                                            topLeft = leftR,
                                                            bottomLeft = leftR,
                                                            topRight = rightR,
                                                            bottomRight = rightR
                                                        )
                                                    )
                                                }
                                                if (!isFused) {
                                                    drawPath(barPath, color = c1)
                                                } else {
                                                    // Tight diagonal stripes for fused syllables (e.g. 줬)
                                                    clipPath(barPath) {
                                                        drawRect(color = c1, topLeft = Offset(0f, top), size = Size(size.width, barH))
                                                        val stripe = 2.5.dp.toPx()
                                                        var x = -barH
                                                        while (x < size.width + barH) {
                                                            val p = Path().apply {
                                                                moveTo(x, size.height)
                                                                lineTo(x + stripe, size.height)
                                                                lineTo(x + stripe + barH * 0.7f, top)
                                                                lineTo(x + barH * 0.7f, top)
                                                                close()
                                                            }
                                                            drawPath(p, color = c2)
                                                            x += stripe * 2f
                                                        }
                                                    }
                                                }
                                            }
                                            .padding(bottom = 5.dp)
                                    ) {
                                        Text(
                                            text = sentence.substring(item.start, item.end),
                                            style = MaterialTheme.typography.titleLarge,
                                            color = Color(0xFF1C2430)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(10.dp))
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
            Spacer(Modifier.height(8.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                FlowRow(
                    modifier = Modifier.weight(1f),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    PieceRole.entries.filter { it in presentRoles }.forEach { role ->
                        Surface(
                            color = rolePastelBg(role),
                            shape = RoundedCornerShape(99.dp)
                        ) {
                            Text(
                                text = roleLegendLabel(role),
                                color = roleColor(role),
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                            )
                        }
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(
                        onClick = { onSpeak(false) },
                        modifier = Modifier.size(32.dp)
                    ) {
                        Icon(
                            Icons.AutoMirrored.Filled.VolumeUp,
                            contentDescription = "Listen",
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                    TextButton(
                        onClick = { onSpeak(true) },
                        contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp),
                        modifier = Modifier.height(30.dp)
                    ) {
                        Text("0.7×", style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }
    }
}

@Composable
private fun WordInspectorCard(
    group: WordGroup,
    wordIndex: Int,
    totalWords: Int,
    patterns: List<MatchedPattern>,
    lang: DisplayLang,
    onPrevWord: () -> Unit,
    onNextWord: () -> Unit,
    onSpeakWord: () -> Unit,
    onTapEntry: (DictSummary, List<DictSummary>) -> Unit
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                // Colored-only compact merged morpheme header (no duplicate raw word)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    group.pieces.forEachIndexed { idx, piece ->
                        val shape = RoundedCornerShape(
                            topStart = if (idx == 0) 7.dp else 0.dp,
                            bottomStart = if (idx == 0) 7.dp else 0.dp,
                            topEnd = if (idx == group.pieces.lastIndex) 7.dp else 0.dp,
                            bottomEnd = if (idx == group.pieces.lastIndex) 7.dp else 0.dp
                        )
                        Box(
                            modifier = Modifier
                                .clip(shape)
                                .background(rolePastelBg(piece.role))
                                .clickable(enabled = piece.entry != null) {
                                    piece.entry?.let { e ->
                                        val homs = if (piece.alternates.isNotEmpty()) listOf(e) + piece.alternates else emptyList()
                                        onTapEntry(e, homs)
                                    }
                                }
                                .padding(
                                    start = if (idx == 0) 8.dp else 4.dp,
                                    end = if (idx == group.pieces.lastIndex) 8.dp else 4.dp,
                                    top = 3.dp,
                                    bottom = 3.dp
                                )
                        ) {
                            Text(
                                text = piece.form,
                                style = MaterialTheme.typography.titleLarge,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFF1C2430)
                            )
                        }
                    }
                    Spacer(Modifier.width(4.dp))
                    IconButton(
                        onClick = onSpeakWord,
                        modifier = Modifier.size(30.dp)
                    ) {
                        Icon(
                            Icons.AutoMirrored.Filled.VolumeUp,
                            contentDescription = "Pronounce word",
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }

                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = "${wordIndex + 1} / $totalWords",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    IconButton(
                        enabled = wordIndex > 0,
                        onClick = onPrevWord,
                        modifier = Modifier.size(32.dp)
                    ) {
                        Icon(Icons.Default.ChevronLeft, contentDescription = "Previous word")
                    }
                    IconButton(
                        enabled = wordIndex < totalWords - 1,
                        onClick = onNextWord,
                        modifier = Modifier.size(32.dp)
                    ) {
                        Icon(Icons.Default.ChevronRight, contentDescription = "Next word")
                    }
                }
            }

            Spacer(Modifier.height(8.dp))
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
            Spacer(Modifier.height(6.dp))

            group.pieces.forEach { piece ->
                val entry = piece.entry
                val homs = if (entry != null && piece.alternates.isNotEmpty()) {
                    listOf(entry) + piece.alternates
                } else {
                    emptyList()
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable(enabled = entry != null) { entry?.let { onTapEntry(it, homs) } }
                        .padding(vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.width(108.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                text = entry?.term ?: piece.form,
                                fontWeight = FontWeight.SemiBold,
                                color = roleColor(piece.role),
                                style = MaterialTheme.typography.bodyMedium
                            )
                            if (entry != null && entry.level > 0) {
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    text = entry.levelStars(),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = levelColor(entry.level)
                                )
                            }
                            if (piece.alternates.isNotEmpty()) {
                                Spacer(Modifier.width(4.dp))
                                Surface(
                                    color = MaterialTheme.colorScheme.background,
                                    shape = RoundedCornerShape(99.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                                ) {
                                    Text(
                                        text = "+${piece.alternates.size}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.padding(horizontal = 5.dp)
                                    )
                                }
                            }
                        }
                        Text(
                            text = entry?.posLabel(lang) ?: piece.tag,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = entry?.shortMeaning(lang)?.ifEmpty { "—" } ?: "(not in KRDict)",
                        style = MaterialTheme.typography.bodySmall,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        color = if (entry != null) {
                            MaterialTheme.colorScheme.onSurface
                        } else {
                            MaterialTheme.colorScheme.onSurfaceVariant
                        },
                        modifier = Modifier.weight(1f)
                    )
                    if (entry != null) {
                        Icon(
                            Icons.Default.ChevronRight,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }

            if (patterns.isNotEmpty()) {
                Spacer(Modifier.height(6.dp))
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
                Spacer(Modifier.height(8.dp))
                Text(
                    text = "GRAMMAR PATTERN",
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(4.dp))
                patterns.forEach { pat ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onTapEntry(pat.entry, emptyList()) }
                            .padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = pat.entry.term,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.primary,
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = Modifier.width(108.dp)
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = pat.entry.shortMeaning(lang),
                            style = MaterialTheme.typography.bodySmall,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f)
                        )
                        Icon(
                            Icons.Default.ChevronRight,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }

            Spacer(Modifier.height(4.dp))
            Text(
                text = "Tap any row for full KRDict entry",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun InputLangToggle(
    selected: InputLang,
    onSelect: (InputLang) -> Unit
) {
    Surface(
        color = Color(0xFFF1F5F9),
        shape = RoundedCornerShape(99.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
    ) {
        Row(
            modifier = Modifier.padding(2.dp),
            horizontalArrangement = Arrangement.spacedBy(2.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            listOf(InputLang.KO to "한국어", InputLang.EN to "English").forEach { (mode, label) ->
                val active = selected == mode
                Surface(
                    color = if (active) MaterialTheme.colorScheme.primary else Color.Transparent,
                    shape = RoundedCornerShape(99.dp),
                    modifier = Modifier
                        .clip(RoundedCornerShape(99.dp))
                        .clickable { onSelect(mode) }
                ) {
                    Text(
                        text = label,
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                        color = if (active) Color.White else MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun TranslationCard(
    ready: Boolean,
    downloading: Boolean,
    expanded: Boolean,
    translation: String?,
    onToggle: () -> Unit,
    onOpenPapago: () -> Unit,
    onDownload: () -> Unit
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.35f)
        )
    ) {
        Column {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(onClick = onToggle)
                    .padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Translate, null, Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(
                        text = "Sentence translation",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold
                    )
                }
                Icon(
                    imageVector = if (expanded) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                    contentDescription = if (expanded) "Hide translation" else "Show translation",
                    modifier = Modifier.size(20.dp)
                )
            }
            if (expanded) {
                Column(modifier = Modifier.padding(start = 12.dp, end = 12.dp, bottom = 12.dp)) {
                    if (ready) {
                        Text(
                            text = translation ?: "…",
                            style = MaterialTheme.typography.bodyMedium
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = "Approximate offline translation.",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    } else {
                        OutlinedButton(enabled = !downloading, onClick = onDownload) {
                            if (downloading) {
                                CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                                Spacer(Modifier.width(8.dp))
                                Text("Downloading offline pack…")
                            } else {
                                Icon(Icons.Default.Download, null, Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Download offline translation pack (~30 MB)")
                            }
                        }
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = "Open in Papago ↗",
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.clickable(onClick = onOpenPapago)
                    )
                }
            }
        }
    }
}

private fun isHanjaChar(ch: Char): Boolean =
    ch in '\u4E00'..'\u9FFF' || ch in '\uF900'..'\uFAFF'

private fun relationLabel(type: String, lang: DisplayLang): String {
    val pair = when (type) {
        "유의어" -> "Synonym" to "Synonyme"
        "반대말", "반의어" -> "Antonym" to "Antonyme"
        "높임말" -> "Honorific" to "Honorifique"
        "낮춤말" -> "Humble" to "Humble"
        "참고어" -> "Related" to "Voir aussi"
        "관련어" -> "Related" to "Lié"
        "준말" -> "Short form" to "Forme abrégée"
        "본말" -> "Full form" to "Forme complète"
        "큰말" -> "Strong vowel" to "Voyelle forte"
        "작은말" -> "Light vowel" to "Voyelle légère"
        "센말" -> "Tense form" to "Forme tendue"
        "여린말" -> "Soft form" to "Forme douce"
        else -> return type
    }
    return if (lang == DisplayLang.FR) pair.second else pair.first
}

private fun cleanSenseGloss(raw: String): String {
    val t = raw.trim()
    return if (t.isEmpty() || t.equals("(no equivalent expression)", ignoreCase = true) ||
        t.equals("no equivalent expression", ignoreCase = true)
    ) {
        ""
    } else {
        raw
    }
}

@Composable
private fun JosaPopupDialog(
    onDismissRequest: () -> Unit,
    backgroundColor: Color = MaterialTheme.colorScheme.surface,
    content: @Composable () -> Unit
) {
    Dialog(
        onDismissRequest = onDismissRequest,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            color = backgroundColor,
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            shadowElevation = 8.dp,
            modifier = Modifier
                .fillMaxWidth(0.94f)
                .heightIn(max = 680.dp)
        ) {
            content()
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun EntryDetailPopup(
    detail: DictDetail,
    homonyms: List<DictSummary>,
    lang: DisplayLang,
    canGoBack: Boolean,
    onBack: () -> Unit,
    onClose: () -> Unit,
    onSpeak: () -> Unit,
    onSelectEntry: (Long) -> Unit,
    onSelectHomonym: (DictSummary) -> Unit,
    onFindByHanja: suspend (Char) -> List<DictSummary>,
    onSelectExample: (String) -> Unit
) {
    val s = detail.summary
    val scope = rememberCoroutineScope()
    var activeHanja by remember(s.id) { mutableStateOf<Char?>(null) }
    var hanjaEntries by remember(s.id) { mutableStateOf<List<DictSummary>?>(null) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 18.dp, vertical = 14.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            FlowRow(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(4.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                itemVerticalAlignment = Alignment.CenterVertically
            ) {
                if (canGoBack) {
                    IconButton(
                        onClick = onBack,
                        modifier = Modifier.size(32.dp)
                    ) {
                        Icon(
                            Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Back",
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }
                Text(
                    text = s.term + if (s.homonym > 0) " ${s.homonym}" else "",
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold
                )
                IconButton(
                    onClick = onSpeak,
                    modifier = Modifier.size(34.dp)
                ) {
                    Icon(
                        Icons.AutoMirrored.Filled.VolumeUp,
                        contentDescription = "Pronounce entry",
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(20.dp)
                    )
                }
                if (s.origin.isNotEmpty()) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        s.origin.forEach { ch ->
                            if (isHanjaChar(ch)) {
                                val selected = activeHanja == ch
                                Surface(
                                    color = if (selected) MaterialTheme.colorScheme.primary else Color(0xFFEEF4FC),
                                    shape = RoundedCornerShape(5.dp),
                                    border = BorderStroke(
                                        1.dp,
                                        if (selected) MaterialTheme.colorScheme.primary else Color(0xFFDBE7F7)
                                    ),
                                    modifier = Modifier.clickable {
                                        if (activeHanja == ch) {
                                            activeHanja = null
                                            hanjaEntries = null
                                        } else {
                                            activeHanja = ch
                                            hanjaEntries = null
                                            scope.launch {
                                                val found = onFindByHanja(ch).filter { it.id != s.id }
                                                if (activeHanja == ch) hanjaEntries = found
                                            }
                                        }
                                    }
                                ) {
                                    Text(
                                        text = ch.toString(),
                                        style = MaterialTheme.typography.titleMedium,
                                        color = if (selected) Color.White else MaterialTheme.colorScheme.primary,
                                        modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp)
                                    )
                                }
                            } else {
                                Text(
                                    text = ch.toString(),
                                    style = MaterialTheme.typography.titleMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
                }
                if (s.level > 0) {
                    Surface(
                        color = levelColor(s.level),
                        shape = RoundedCornerShape(4.dp)
                    ) {
                        Text(
                            text = s.levelStars(),
                            color = Color.White,
                            style = MaterialTheme.typography.labelSmall,
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                        )
                    }
                }
            }
            IconButton(
                onClick = onClose,
                modifier = Modifier.size(32.dp)
            ) {
                Icon(
                    Icons.Default.Clear,
                    contentDescription = "Close",
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(20.dp)
                )
            }
        }

        val subtitle = buildList {
            val pos = s.posLabel(lang)
            if (pos.isNotEmpty()) add(pos)
            if (s.pron.isNotEmpty()) add("[${s.pron}]")
        }.joinToString("  ·  ")
        if (subtitle.isNotEmpty()) {
            Spacer(Modifier.height(4.dp))
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        if (detail.forms.isNotEmpty()) {
            Spacer(Modifier.height(4.dp))
            Text(
                text = "Forms: ${detail.forms}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        if (homonyms.size > 1) {
            Spacer(Modifier.height(8.dp))
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                homonyms.forEach { hom ->
                    val active = hom.id == s.id
                    val short = hom.shortMeaning(lang).substringBefore(';').substringBefore(',').trim()
                    val label = hom.term + if (hom.homonym > 0) " ${hom.homonym}" else ""
                    Surface(
                        color = if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.background,
                        shape = RoundedCornerShape(99.dp),
                        border = BorderStroke(
                            1.dp,
                            if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant
                        ),
                        modifier = Modifier
                            .clip(RoundedCornerShape(99.dp))
                            .clickable(enabled = !active) { onSelectHomonym(hom) }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Text(
                                text = label,
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.Bold,
                                color = if (active) Color.White else MaterialTheme.colorScheme.onSurface
                            )
                            if (short.isNotEmpty()) {
                                Text(
                                    text = short,
                                    style = MaterialTheme.typography.labelSmall,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    color = if (active) Color.White.copy(alpha = 0.85f) else MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
                }
            }
        }

        activeHanja?.let { ch ->
            Spacer(Modifier.height(10.dp))
            Surface(
                color = MaterialTheme.colorScheme.background,
                shape = RoundedCornerShape(8.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        val list = hanjaEntries
                        Text(
                            text = if (list != null) "WORDS WITH $ch (${list.size})" else "WORDS WITH $ch…",
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        IconButton(
                            onClick = {
                                activeHanja = null
                                hanjaEntries = null
                            },
                            modifier = Modifier.size(24.dp)
                        ) {
                            Icon(
                                Icons.Default.Clear,
                                contentDescription = "Close Hanja family",
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }
                    val list = hanjaEntries
                    if (list == null) {
                        Text(
                            text = "Loading…",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    } else if (list.isEmpty()) {
                        Text(
                            text = "No other KRDict entries with $ch.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    } else {
                        Spacer(Modifier.height(4.dp))
                        list.forEach { item ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { onSelectEntry(item.id) }
                                    .padding(vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(
                                    text = item.term + if (item.homonym > 0) " ${item.homonym}" else "",
                                    style = MaterialTheme.typography.bodySmall,
                                    fontWeight = FontWeight.SemiBold,
                                    color = MaterialTheme.colorScheme.primary
                                )
                                if (item.origin.isNotEmpty()) {
                                    Text(
                                        text = item.origin,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                if (item.level > 0) {
                                    Text(
                                        text = item.levelStars(),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = levelColor(item.level)
                                    )
                                }
                                val meaning = cleanSenseGloss(item.shortMeaning(lang))
                                if (meaning.isNotEmpty()) {
                                    Text(
                                        text = meaning,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        if (detail.conjugations.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            Surface(
                color = MaterialTheme.colorScheme.background,
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text(
                        text = "Conjugation",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.primary
                    )
                    Spacer(Modifier.height(4.dp))
                    detail.conjugations.forEach { (label, form) ->
                        Row(modifier = Modifier.padding(vertical = 2.dp)) {
                            Text(
                                text = label,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.width(108.dp)
                            )
                            Text(
                                text = form,
                                style = MaterialTheme.typography.bodySmall,
                                fontWeight = FontWeight.Medium
                            )
                        }
                    }
                }
            }
        }

        Spacer(Modifier.height(12.dp))
        HorizontalDivider()
        Spacer(Modifier.height(10.dp))

        detail.senses.forEachIndexed { idx, sense ->
            val num = if (detail.senses.size > 1) "${idx + 1}. " else ""
            val gloss = cleanSenseGloss(sense.gloss(lang))
            val defn = sense.defn(lang)
            if (gloss.isNotEmpty() && !s.isGrammar) {
                Text(
                    text = "$num$gloss",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold
                )
            }
            if (defn.isNotEmpty()) {
                Text(
                    text = if (s.isGrammar || gloss.isEmpty()) "$num$defn" else defn,
                    style = MaterialTheme.typography.bodyMedium
                )
            }
            if (sense.koDefn.isNotEmpty()) {
                Spacer(Modifier.height(2.dp))
                Text(
                    text = sense.koDefn,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (sense.patterns.isNotEmpty()) {
                Spacer(Modifier.height(2.dp))
                Text(
                    text = sense.patterns.joinToString(" · "),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.primary
                )
            }
            if (sense.relations.isNotEmpty()) {
                val grouped = LinkedHashMap<String, MutableList<DictRelation>>()
                sense.relations.forEach { rel ->
                    val list = grouped.getOrPut(relationLabel(rel.type, lang)) { mutableListOf() }
                    if (list.none { it.entryId == rel.entryId }) list.add(rel)
                }
                Spacer(Modifier.height(6.dp))
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    grouped.forEach { (label, rels) ->
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                            itemVerticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = label,
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            rels.forEach { rel ->
                                Surface(
                                    color = Color(0xFFEEF4FC),
                                    shape = RoundedCornerShape(99.dp),
                                    border = BorderStroke(1.dp, Color(0xFFDBE7F7)),
                                    modifier = Modifier.clickable { onSelectEntry(rel.entryId) }
                                ) {
                                    Text(
                                        text = rel.term,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.primary,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }
            if (sense.examples.isNotEmpty()) {
                var examplesExpanded by remember(s.id, idx) { mutableStateOf(false) }
                val exLabel = if (lang == DisplayLang.FR) "Exemples" else "Examples"
                Spacer(Modifier.height(4.dp))
                Row(
                    modifier = Modifier
                        .clickable { examplesExpanded = !examplesExpanded }
                        .padding(vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = if (examplesExpanded) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(Modifier.width(2.dp))
                    Text(
                        text = "$exLabel (${sense.examples.size})",
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Medium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                if (examplesExpanded) {
                    Spacer(Modifier.height(4.dp))
                    sense.examples.forEach { ex ->
                        Text(
                            text = "• $ex",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.85f),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    onSelectExample(ex.substringBefore(" / ").trim())
                                }
                                .padding(start = 8.dp, top = 5.dp, bottom = 5.dp)
                        )
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
        }

        Text(
            text = "Source: 한국어기초사전 (National Institute of Korean Language), CC BY-SA 2.0 KR",
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

private val HISTORY_DATE_FMT: DateTimeFormatter =
    DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm").withZone(ZoneId.systemDefault())

@Composable
private fun HistoryPopup(
    items: List<HistoryItem>,
    statusMessage: String?,
    onClose: () -> Unit,
    onSelect: (HistoryItem) -> Unit,
    onToggleStar: (HistoryItem) -> Unit,
    onDelete: (HistoryItem) -> Unit,
    onClearUnstarred: () -> Unit,
    onExport: () -> Unit,
    onImport: () -> Unit
) {
    var starredOnly by remember { mutableStateOf(false) }
    var menuExpanded by remember { mutableStateOf(false) }
    var confirmClear by remember { mutableStateOf(false) }

    val visible = if (starredOnly) items.filter { it.starred } else items
    val hasUnstarred = items.any { !it.starred }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(16.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = "History (${visible.size})",
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold
            )
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                FilterChip(
                    selected = starredOnly,
                    onClick = { starredOnly = !starredOnly },
                    label = { Text("Starred") },
                    leadingIcon = {
                        Icon(
                            imageVector = if (starredOnly) Icons.Default.Star else Icons.Default.StarBorder,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                )
                Box {
                    IconButton(
                        onClick = { menuExpanded = true },
                        modifier = Modifier.size(36.dp)
                    ) {
                        Icon(Icons.Default.MoreVert, contentDescription = "History options")
                    }
                    DropdownMenu(
                        expanded = menuExpanded,
                        onDismissRequest = { menuExpanded = false }
                    ) {
                        DropdownMenuItem(
                            text = { Text("Export JSON") },
                            enabled = items.isNotEmpty(),
                            onClick = {
                                menuExpanded = false
                                onExport()
                            }
                        )
                        DropdownMenuItem(
                            text = { Text("Import JSON") },
                            onClick = {
                                menuExpanded = false
                                onImport()
                            }
                        )
                        DropdownMenuItem(
                            text = { Text("Clear unstarred") },
                            enabled = hasUnstarred,
                            onClick = {
                                menuExpanded = false
                                confirmClear = true
                            }
                        )
                    }
                }
                IconButton(
                    onClick = onClose,
                    modifier = Modifier.size(36.dp)
                ) {
                    Icon(
                        Icons.Default.Clear,
                        contentDescription = "Close",
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
        }

        if (statusMessage != null) {
            Text(
                text = statusMessage,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.padding(bottom = 6.dp)
            )
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))

        if (visible.isEmpty()) {
            Text(
                text = if (starredOnly) "No starred sentences." else "No history yet.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(vertical = 24.dp)
            )
        } else {
            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 460.dp)
            ) {
                items(visible, key = { it.text }) { item ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onSelect(item) }
                            .padding(vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = item.text,
                                style = MaterialTheme.typography.bodyMedium,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = HISTORY_DATE_FMT.format(Instant.ofEpochMilli(item.timestamp)),
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        IconButton(
                            onClick = { onToggleStar(item) },
                            modifier = Modifier.size(36.dp)
                        ) {
                            Icon(
                                imageVector = if (item.starred) Icons.Default.Star else Icons.Default.StarBorder,
                                contentDescription = if (item.starred) "Unstar" else "Star",
                                tint = if (item.starred) Color(0xFFF59E0B) else MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        IconButton(
                            onClick = { onDelete(item) },
                            modifier = Modifier.size(36.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.DeleteOutline,
                                contentDescription = "Delete",
                                tint = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.35f))
                }
            }
        }
    }

    if (confirmClear) {
        AlertDialog(
            onDismissRequest = { confirmClear = false },
            title = { Text("Clear unstarred history?") },
            text = { Text("Starred sentences will be kept.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmClear = false
                    onClearUnstarred()
                }) {
                    Text("Clear")
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmClear = false }) {
                    Text("Cancel")
                }
            }
        )
    }
}

private fun roleColor(role: PieceRole): Color = when (role) {
    PieceRole.NOUN -> Color(0xFF1E3A8A)
    PieceRole.VERB -> Color(0xFF991B1B)
    PieceRole.ADJECTIVE -> Color(0xFF5B21B6)
    PieceRole.MODIFIER -> Color(0xFF9A3412)
    PieceRole.PARTICLE -> Color(0xFF14532D)
    PieceRole.ENDING -> Color(0xFF78350F)
    PieceRole.AFFIX -> Color(0xFF155E75)
}

private fun rolePastelBg(role: PieceRole): Color = when (role) {
    PieceRole.NOUN -> Color(0xFFBFDBFE)
    PieceRole.VERB -> Color(0xFFFECACA)
    PieceRole.ADJECTIVE -> Color(0xFFDDD6FE)
    PieceRole.MODIFIER -> Color(0xFFFED7AA)
    PieceRole.PARTICLE -> Color(0xFFBBF7D0)
    PieceRole.ENDING -> Color(0xFFFDE68A)
    PieceRole.AFFIX -> Color(0xFFA5F3FC)
}

private fun roleUnderlineColor(role: PieceRole): Color = when (role) {
    PieceRole.NOUN -> Color(0xFF60A5FA)
    PieceRole.VERB -> Color(0xFFF87171)
    PieceRole.ADJECTIVE -> Color(0xFFA78BFA)
    PieceRole.MODIFIER -> Color(0xFFFB923C)
    PieceRole.PARTICLE -> Color(0xFF4ADE80)
    PieceRole.ENDING -> Color(0xFFFACC15)
    PieceRole.AFFIX -> Color(0xFF22D3EE)
}

private fun roleLegendLabel(role: PieceRole): String = when (role) {
    PieceRole.NOUN -> "Noun"
    PieceRole.VERB -> "Verb"
    PieceRole.ADJECTIVE -> "Adjective"
    PieceRole.MODIFIER -> "Adverb / Det"
    PieceRole.PARTICLE -> "Particle"
    PieceRole.ENDING -> "Ending"
    PieceRole.AFFIX -> "Affix"
}

private fun levelColor(level: Int): Color = when (level) {
    3 -> Color(0xFF27AE60)
    2 -> Color(0xFF2980B9)
    else -> Color(0xFFE67E22)
}
