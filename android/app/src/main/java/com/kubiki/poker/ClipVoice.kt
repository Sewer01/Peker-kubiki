package com.kubiki.poker

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.util.Log
import org.json.JSONObject

/**
 * Озвучка из заранее записанных кусочков. Нужна, когда системный речевой движок
 * не знает русский: фраза собирается из слов, для которых есть файл.
 * Неизвестные слова (имена игроков) просто пропускаются.
 */
class ClipVoice(ctx: Context) {

    private val assets = ctx.assets
    private val words = HashMap<String, String>()
    private val player = MediaPlayer()
    private val queue = ArrayDeque<String>()
    private var playing = false

    init {
        try {
            val json = assets.open("voice/manifest.json").bufferedReader().use { it.readText() }
            val o = JSONObject(json)
            val it = o.keys()
            while (it.hasNext()) { val k = it.next(); words[normalize(k)] = o.getString(k) }
            Log.i(TAG, "озвучка: фрагментов " + words.size)
        } catch (e: Exception) {
            Log.e(TAG, "озвучка: список слов не прочитан: " + e.message)
        }
        player.setAudioAttributes(AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
    }

    private fun normalize(s: String): String =
        s.lowercase().replace('ё', 'е').replace(Regex("[^0-9a-zа-я ]"), "").trim().replace(Regex("\\s+"), " ")

    fun speak(text: String) {
        val parts = text.lowercase().replace('ё', 'е').split(Regex("[^0-9a-zа-я]+")).filter { it.isNotBlank() }
        val clips = ArrayList<String>()
        val skipped = ArrayList<String>()
        for (w in parts) {
            val f = words[w]
            if (f != null) clips.add("voice/" + f) else skipped.add(w)
        }
        Log.i(TAG, "озвучка: " + clips.map { it.substringAfterLast('/').removeSuffix(".wav") }.joinToString(" ") +
                (if (skipped.isEmpty()) "" else " | пропущено: " + skipped.joinToString(" ")))
        if (clips.isEmpty()) return
        synchronized(queue) { queue.clear(); queue.addAll(clips) }
        if (!playing) playNext()
    }

    private fun playNext() {
        val next: String = synchronized(queue) {
            if (queue.isEmpty()) { playing = false; return }
            queue.removeFirst()
        }
        playing = true
        try {
            player.reset()
            val afd = assets.openFd(next)
            player.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
            afd.close()
            player.setOnCompletionListener { playNext() }
            player.setOnErrorListener { _, _, _ -> playNext(); true }
            player.prepare()
            player.start()
        } catch (e: Exception) {
            Log.e(TAG, "фрагмент не заиграл: " + e.message)
            playNext()
        }
    }

    fun ready(): Boolean = words.isNotEmpty()

    fun release() { try { player.release() } catch (e: Exception) { } }

    companion object { const val TAG = "PokerKubiki" }
}