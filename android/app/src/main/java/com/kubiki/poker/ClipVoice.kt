package com.kubiki.poker

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.util.Log
import org.json.JSONObject

/**
 * Озвучка из заранее записанных кусочков: нужна, когда системный движок не знает русский.
 * Фраза собирается в один буфер и играется целиком — так нет задержек между словами.
 * Из каждого кусочка срезается тишина в начале и в конце.
 */
class ClipVoice(ctx: Context) {

    private val assets = ctx.assets
    private val words = HashMap<String, ShortArray>()
    private var rate = 22050
    @Volatile private var generation = 0

    init {
        try {
            val json = assets.open("voice/manifest.json").bufferedReader().use { it.readText() }
            val o = JSONObject(json)
            val keys = o.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                try {
                    val pcm = readWav("voice/" + o.getString(k))
                    if (pcm.isNotEmpty()) words[normalize(k)] = pcm
                } catch (e: Exception) { Log.w(TAG, "фрагмент " + k + ": " + e.message) }
            }
            Log.i(TAG, "озвучка: фрагментов " + words.size)
        } catch (e: Exception) {
            Log.e(TAG, "озвучка: список слов не прочитан: " + e.message)
        }
    }

    private fun normalize(s: String): String =
        s.lowercase().replace('ё', 'е').replace(Regex("[^0-9a-zа-я ]"), "").trim().replace(Regex("\\s+"), " ")

    /** Читает mono PCM16 WAV и срезает тишору по краям. */
    private fun readWav(path: String): ShortArray {
        val bytes = assets.open(path).use { input -> input.readBytes() }
        var pos = 12
        var dataStart = -1
        var dataLen = 0
        var channels = 1
        var bits = 16
        rate = 22050
        while (pos + 8 <= bytes.size) {
            val id = String(bytes, pos, 4, Charsets.US_ASCII)
            val len = (bytes[pos + 4].toInt() and 255) or ((bytes[pos + 5].toInt() and 255) shl 8) or
                ((bytes[pos + 6].toInt() and 255) shl 16) or ((bytes[pos + 7].toInt() and 255) shl 24)
            if (id == "fmt ") {
                channels = (bytes[pos + 10].toInt() and 255) or ((bytes[pos + 11].toInt() and 255) shl 8)
                rate = (bytes[pos + 12].toInt() and 255) or ((bytes[pos + 13].toInt() and 255) shl 8) or
                    ((bytes[pos + 14].toInt() and 255) shl 16) or ((bytes[pos + 15].toInt() and 255) shl 24)
                bits = (bytes[pos + 22].toInt() and 255) or ((bytes[pos + 23].toInt() and 255) shl 8)
            } else if (id == "data") { dataStart = pos + 8; dataLen = len; break }
            pos += 8 + len + (len and 1)
        }
        if (dataStart < 0 || bits != 16 || channels != 1) return ShortArray(0)
        val n = minOf(dataLen / 2, (bytes.size - dataStart) / 2)
        val pcm = ShortArray(n)
        for (i in 0 until n) pcm[i] = ((bytes[dataStart + i * 2].toInt() and 255) or
            ((bytes[dataStart + i * 2 + 1].toInt() and 255) shl 8)).toShort()
        return trim(pcm)
    }

    private fun trim(pcm: ShortArray): ShortArray {
        val th = 450
        var a = 0
        while (a < pcm.size && Math.abs(pcm[a].toInt()) < th) a++
        var b = pcm.size - 1
        while (b > a && Math.abs(pcm[b].toInt()) < th) b--
        if (a >= b) return ShortArray(0)
        val pad = (rate * 0.02).toInt()
        val from = (a - pad).coerceAtLeast(0)
        val to = (b + pad * 3).coerceAtMost(pcm.size)
        return pcm.copyOfRange(from, to)
    }

    /** Собирает фразу в поток и играет. Возвращает длительность в миллисекундах. */
    fun speak(text: String): Long {
        val parts = text.lowercase().replace('ё', 'е').split(Regex("[^0-9a-zа-я]+")).filter { it.isNotBlank() }
        val chunks = ArrayList<ShortArray>()
        val said = ArrayList<String>()
        val skipped = ArrayList<String>()
        val gap = ShortArray((rate * 0.045).toInt())
        for (raw in parts) {
            val w = if (raw.length == 1 && raw[0].isDigit()) DIGITS[raw] ?: raw else raw
            val c = words[w]
            if (c != null && c.isNotEmpty()) { chunks.add(c); chunks.add(gap); said.add(w) } else skipped.add(w)
        }
        if (chunks.isEmpty()) return 0
        var total = 0
        for (c in chunks) total += c.size
        val bytes = ByteArray(total * 2)
        var at = 0
        for (c in chunks) {
            for (i in 0 until c.size) {
                bytes[at] = (c[i].toInt() and 255).toByte()
                bytes[at + 1] = ((c[i].toInt() shr 8) and 255).toByte()
                at += 2
            }
        }
        val minBuf = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val track = AudioTrack(
            AudioManager.STREAM_MUSIC, rate, AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT, maxOf(minBuf * 2, 8192), AudioTrack.MODE_STREAM)
        if (track.state != AudioTrack.STATE_INITIALIZED) {
            Log.e(TAG, "плеер не инициализирован")
            try { track.release() } catch (ignored: Exception) { }
            return 0
        }
        val ms = total.toLong() * 1000 / rate
        Log.i(TAG, "озвучка (" + ms + " мс): " + said.joinToString(" ") +
                (if (skipped.isEmpty()) "" else " | пропущено: " + skipped.joinToString(" ")))
        val gen = ++generation
        Thread {
            try {
                track.play()
                var off = 0
                while (off < bytes.size && gen == generation) {
                    val n = minOf(4096, bytes.size - off)
                    val wrote = track.write(bytes, off, n)
                    if (wrote <= 0) break
                    off += wrote
                }
            } catch (e: Exception) {
                Log.e(TAG, "не доиграло: " + e.message)
            } finally {
                try { track.stop() } catch (ignored: Exception) { }
                try { track.release() } catch (ignored: Exception) { }
            }
        }.start()
        return ms
    }

    fun stop() {
        generation++
    }

    fun ready(): Boolean = words.isNotEmpty()

    companion object {
        const val TAG = "PokerKubiki"
        // Цифры встречаются в именах игроков («Игрок 2») — проговариваем их словами
        val DIGITS = mapOf("0" to "ноль", "1" to "один", "2" to "два", "3" to "три", "4" to "четыре",
            "5" to "пять", "6" to "шесть", "7" to "семь", "8" to "восемь", "9" to "девять")
    }
}