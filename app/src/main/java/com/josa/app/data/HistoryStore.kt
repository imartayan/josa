package com.josa.app.data

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant

data class HistoryItem(
    val text: String,
    val timestamp: Long,
    val starred: Boolean = false
)

// ponytail: flat JSON file rewritten on each change; move to SQLite if history exceeds a few thousand items
class HistoryStore(private val file: File) {

    fun load(): List<HistoryItem> {
        if (!file.exists()) return emptyList()
        return runCatching { parseJson(file.readText()) }.getOrDefault(emptyList())
    }

    fun record(text: String, now: Long = System.currentTimeMillis()): List<HistoryItem> {
        val clean = text.trim()
        val key = normKey(clean)
        if (key.isEmpty()) return load()
        val current = load().toMutableList()
        val idx = current.indexOfFirst { normKey(it.text) == key }
        if (idx >= 0) {
            current[idx] = current[idx].copy(text = clean, timestamp = now)
        } else {
            current += HistoryItem(text = clean, timestamp = now, starred = false)
        }
        return save(current)
    }

    fun toggleStar(text: String): List<HistoryItem> {
        val key = normKey(text)
        val updated = load().map { item ->
            if (normKey(item.text) == key) item.copy(starred = !item.starred) else item
        }
        return save(updated)
    }

    fun delete(text: String): List<HistoryItem> {
        val key = normKey(text)
        val updated = load().filterNot { normKey(it.text) == key }
        return save(updated)
    }

    fun clearUnstarred(): List<HistoryItem> {
        val updated = load().filter { it.starred }
        return save(updated)
    }

    fun importJson(json: String): Pair<List<HistoryItem>, Int> {
        val incoming = parseJson(json)
        val merged = linkedMapOf<String, HistoryItem>()
        for (item in load()) {
            merged[normKey(item.text)] = item
        }
        for (item in incoming) {
            val key = normKey(item.text)
            val prev = merged[key]
            merged[key] = if (prev == null) {
                item
            } else {
                val newer = if (item.timestamp >= prev.timestamp) item else prev
                newer.copy(starred = prev.starred || item.starred)
            }
        }
        return save(merged.values.toList()) to incoming.size
    }

    private fun save(items: List<HistoryItem>): List<HistoryItem> {
        val sorted = items.sortedByDescending { it.timestamp }
        file.parentFile?.mkdirs()
        file.writeText(toJson(sorted))
        return sorted
    }

    companion object {
        fun normKey(text: String): String = text.filterNot { it.isWhitespace() }

        fun toJson(items: List<HistoryItem>): String {
            val arr = JSONArray()
            for (item in items.sortedByDescending { it.timestamp }) {
                arr.put(
                    JSONObject()
                        .put("text", item.text)
                        .put("date", Instant.ofEpochMilli(item.timestamp).toString())
                        .put("starred", item.starred)
                )
            }
            return arr.toString(2)
        }

        fun parseJson(json: String): List<HistoryItem> {
            val arr = JSONArray(json.trim())
            val out = linkedMapOf<String, HistoryItem>()
            val now = System.currentTimeMillis()
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                val text = obj.optString("text", "").trim()
                val key = normKey(text)
                if (key.isEmpty()) continue
                val ts = parseTimestamp(obj, now)
                val starred = obj.optBoolean("starred", false)
                val item = HistoryItem(text = text, timestamp = ts, starred = starred)
                val prev = out[key]
                out[key] = if (prev == null) {
                    item
                } else {
                    val newer = if (item.timestamp >= prev.timestamp) item else prev
                    newer.copy(starred = prev.starred || item.starred)
                }
            }
            return out.values.sortedByDescending { it.timestamp }
        }

        private fun parseTimestamp(obj: JSONObject, fallback: Long): Long {
            val rawDate = obj.optString("date", "")
            if (rawDate.isNotEmpty()) {
                try { return Instant.parse(rawDate).toEpochMilli() } catch (_: Exception) {}
            }
            if (obj.has("timestamp")) {
                return obj.optLong("timestamp", fallback)
            }
            return fallback
        }
    }
}
