package com.kubiki.poker

import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import java.io.File
import java.io.FileOutputStream
import kotlin.math.abs

/**
 * Слушает микрофон офлайн-моделью Vosk и передаёт фразы на страницу.
 *
 * Захват сделан вручную, а не готовым SpeechService: тот всегда просит 16000 Гц с
 * основного микрофона, а часть телефонов на таком режиме пишет тишину — звук формально
 * идёт, Vosk отвечает пустыми частичными результатами, и слов не слышно никогда.
 * Здесь перебираются источники и частоты, выбирается режим с живым нерезаным звуком,
 * при необходимости частота понижается до 16000 Гц.
 */
class VoiceBridge(private val activity: MainActivity) {

    private var recognizer: Recognizer? = null
    private var model: Model? = null
    private val ui = Handler(Looper.getMainLooper())
    @Volatile private var paused = false
    @Volatile private var running = false
    @Volatile private var resumeAt = 0L            // до этого времени ещё звучит голос программы
    @Volatile private var dropPartial = false      // фразу до начала нашей озвучки сбрасываем
    private val echoLock = Any()
    private var echoWords: Set<String> = emptySet()
    private var echoUntil = 0L
    private var hardMuteUntil = 0L                 // сразу после озвучки не принимаем вообще ничего
    private var worker: Thread? = null

    companion object {
        const val MODEL_DIR = "vosk-model-small-ru-0.22"
        private const val TAG = "PokerKubiki"
        private val SOURCES = intArrayOf(
            MediaRecorder.AudioSource.VOICE_RECOGNITION,     // обычно лучший вариант для распознавания
            MediaRecorder.AudioSource.UNPROCESSED,           // сырой поток: без автоматической громкости
            MediaRecorder.AudioSource.CAMCORDER,
            MediaRecorder.AudioSource.MIC,
            MediaRecorder.AudioSource.DEFAULT
        )
        private const val TARGET = 16000
        private const val MIN_CONF = 0.20                    // ниже этой уверенности фразу не принимаем
        private const val ENDPOINT_SILENCE = 1200L           // мс тишины, после которых фраза считается законченной

        /** Достает модель из assets в память приложения — один раз при первом запуске. */
        fun modelDir(ctx: Context): File? {
            val root = File(ctx.filesDir, "model")
            val target = File(root, MODEL_DIR)
            val marker = File(target, ".ready")
            if (!marker.exists()) {
                try {
                    root.deleteRecursively()
                    copyAsset(ctx, "model/" + MODEL_DIR, root)
                    marker.createNewFile()
                } catch (e: Exception) {
                    Log.e(TAG, "модель не распаковалась: " + e.message)
                    return null
                }
            }
            return if (target.isDirectory) target else null
        }

        private fun copyAsset(ctx: Context, path: String, destRoot: File) {
            val kids = ctx.assets.list(path) ?: emptyArray()
            if (kids.isEmpty()) {
                val out = File(destRoot, path.substringAfter("model/"))
                out.parentFile?.mkdirs()
                ctx.assets.open(path).use { input -> FileOutputStream(out).use { input.copyTo(it) } }
                return
            }
            for (k in kids) copyAsset(ctx, path + "/" + k, destRoot)
        }
    }

    fun start(grammar: String) {
        stopQuiet()
        send("onNote", JSONObject.quote("готовлю распознавание…"))
        Thread {
            val dir = modelDir(activity)
            if (dir == null) {
                Log.e(TAG, "модель не найдена")
                send("onState", "false"); fail("модель распознавания не найдена в установочном пакете")
                return@Thread
            }
            try {
                if (model == null) {
                    val t0 = System.currentTimeMillis()
                    model = Model(dir.absolutePath)
                    Log.i(TAG, "модель загружена за " + (System.currentTimeMillis() - t0) + " мс")
                }
                val rec = Recognizer(model!!, TARGET.toFloat())
                if (grammar.isNotBlank()) rec.setGrammar(grammar)
                recognizer = rec
                running = true
                worker = Thread { loop(rec) }.apply { isDaemon = true; start() }
            } catch (e: Exception) {
                Log.e(TAG, "не удалось начать слушать: " + e.message)
                send("onState", "false"); fail(e.message ?: "микрофон недоступен")
            }
        }.start()
    }

    /**
     * На время озвучки перестаём слушать: иначе программа слышит саму себя.
     * Снимаем паузу, когда голос действительно договорил (об этом сообщает движок),
     * и добавляем короткий запас, чтобы не подхватить окончание собственного слова.
     */
    fun setPaused(paused: Boolean) {
        this.paused = paused
        if (paused) dropPartial = true else resumeAt = System.currentTimeMillis() + 600
    }

    /**
     * Запоминает, что программа сказала вслух. Слова из этой фразы командой быть не могут:
     * микрофон обязательно успевает поймать окончание собственного голоса, и без такой
     * защиты программа запускает сама себя по кругу.
     */
    fun noteSpoken(text: String) {
        val words = wordsOf(text)
        synchronized(echoLock) {
            echoWords = words
            echoUntil = System.currentTimeMillis() + 6000L + text.length * 60L
        }
    }

    /**
     * Голос договорил. Первые две секунды не принимаем ничего: огрызок собственной фразы
     * приходит не мгновенно, он ещё должен дотерпеть до конца фразы в распознавателе.
     * Дальше ещё на две с половиной секунды отбрасываются фразы, целиком состоящие из
     * слов нашего же ответа.
     */
    fun endSpoken() {
        val now = System.currentTimeMillis()
        synchronized(echoLock) {
            hardMuteUntil = now + 2000L
            echoUntil = now + 4500L
        }
    }

    private fun wordsOf(text: String): Set<String> =
        text.lowercase().map { if (it.isLetter()) it else ' ' }.joinToString("")
            .split(' ').filter { it.length >= 3 }.toSet()

    private fun isEcho(text: String): Boolean {
        val words = text.lowercase().map { if (it.isLetter()) it else ' ' }.joinToString("")
            .split(' ').filter { it.isNotEmpty() }
        if (words.isEmpty()) return false
        val spoken = synchronized(echoLock) {
            if (System.currentTimeMillis() < hardMuteUntil) return true
            if (System.currentTimeMillis() > echoUntil) emptySet() else echoWords
        }
        if (spoken.isEmpty()) return false
        return words.all { w -> spoken.any { s -> s.startsWith(w) || w.startsWith(s) } }
    }

    fun stop() { stopQuiet(); send("onState", "false") }

    private fun stopQuiet() {
        running = false
        try { worker?.join(400) } catch (e: Exception) { }
        worker = null
        try { recognizer?.close() } catch (e: Exception) { }
        recognizer = null
    }

    /** Пробует режимы микрофона, выбирает лучший и слушает им. */
    private fun loop(rec: Recognizer) {
        val good = ArrayList<Mode>()

        for (rate in intArrayOf(TARGET, 44100, 48000)) {
            for (src in SOURCES) {
                if (!running) return
                val m = probeMode(src, rate)
                if (m != null) {
                    good.add(m)
                    if (rate == TARGET && good.size >= 1 && m.peak >= 400 && m.clip <= 0.01) break
                }
            }
            if (good.isNotEmpty()) break            // если 16000 Гц где-то работает — других частот не надо
        }
        if (good.isEmpty()) {
            Log.e(TAG, "не нашёлся ни один режим микрофона со звуком")
            send("onState", "false")
            fail("микрофон не передаёт звук — проверьте, не закрыт ли он другим приложением")
            return
        }
        // Из режимов без среза берём самый громкий; если все режут — тот, что меньше режет.
        val clean = good.filter { it.clip <= 0.01 }
        val best = if (clean.isNotEmpty()) clean.maxByOrNull { it.peak }!! else good.minByOrNull { it.clip }!!
        Log.i(TAG, "выбран микрофон: источник=" + best.src + " частота=" + best.rate +
            " пик=" + best.peak + " клиппинг=" + Math.round(best.clip * 1000) / 10.0 + "% (проверено режимов: " + good.size + ")")

        val ar = open(best.src, best.rate) ?: return
        val bufSize = bufBytes(best.rate)
        val buf = ShortArray(bufSize / 2)
        try { ar.startRecording() } catch (e: Exception) {
            Log.e(TAG, "запись не началась: " + e.message)
            try { ar.release() } catch (e2: Exception) { }
            send("onState", "false"); fail("не удалось начать запись с микрофона"); return
        }
        send("onState", "true")
        feed(rec, ar, buf, best.rate)
        try { ar.stop() } catch (e: Exception) { }
        try { ar.release() } catch (e: Exception) { }
    }

    /** Открыть поток и за полсекунды померить уровень и долю обрезанных отсчётов. */
    private fun bufBytes(rate: Int): Int {
        val min = try {
            AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        } catch (e: Exception) { -1 }
        return maxOf(if (min > 0) min else rate, rate / 4 * 2)
    }

    private fun open(src: Int, rate: Int): AudioRecord? = try {
        AudioRecord(src, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, bufBytes(rate))
            .takeIf { it.state == AudioRecord.STATE_INITIALIZED }
    } catch (e: Exception) { null }

    private fun probeMode(src: Int, rate: Int): Mode? {
        val ar = open(src, rate) ?: return null
        val buf = ShortArray(bufBytes(rate) / 2)
        try { ar.startRecording() } catch (e: Exception) { try { ar.release() } catch (e2: Exception) { }; return null }
        var peak = 0; var ms = 0; var clipped = 0
        while (running && ms < 600) {
            val n = ar.read(buf, 0, buf.size)
            if (n <= 0) break
            for (i in 0 until n) {
                val v = abs(buf[i].toInt())
                if (v > peak) peak = v
                if (v >= 32700) clipped++
            }
            ms += n * 1000 / rate
        }
        try { ar.stop() } catch (e: Exception) { }
        try { ar.release() } catch (e: Exception) { }
        val clipRatio = if (ms > 0) clipped.toDouble() / (ms * rate / 1000.0) else 0.0
        Log.i(TAG, "режим: источник=" + src + " частота=" + rate + " пик=" + peak +
            " клиппинг=" + Math.round(clipRatio * 1000) / 10.0 + "%")
        return if (peak < 120 || clipRatio > 0.05) null else Mode(src, rate, peak, clipRatio)
    }

    /** Основной цикл: кадры в распознаватель, частичные и итоговые фразы на страницу. */
    private fun feed(rec: Recognizer, ar: AudioRecord, buf: ShortArray, rate: Int) {
        var lastPartial = ""
        var lastVoice = System.currentTimeMillis()
        var lastPartialPoll = 0L
        var lastLevelLog = 0L
        var peak = 0
        while (running) {
            val n = ar.read(buf, 0, buf.size)
            if (n <= 0) { if (!running) break else continue }
            if (paused) continue                                   // голос программы: читаем и выбрасываем
            if (System.currentTimeMillis() < resumeAt) continue
            if (dropPartial) {                                     // огрызок фразы до нашей озвучки кидается
                dropPartial = false
                lastPartial = ""
                try { rec.reset() } catch (e: Exception) { }
            }
            val pcm = if (rate == TARGET) buf.copyOfRange(0, n) else downsample(buf, n, rate)
            for (i in pcm.indices) { val a = abs(pcm[i].toInt()); if (a > peak) peak = a }
            val endpoint = rec.acceptWaveForm(pcm, pcm.size)        // сам распознаватель видит конец фразы
            val now = System.currentTimeMillis()
            if (peak > 1200) lastVoice = now
            if (now - lastPartialPoll > 200) {
                lastPartialPoll = now
                val part = partialOf(rec)
                if (part.isNotEmpty() && part != lastPartial) { lastPartial = part; lastVoice = now; send("onPartial", JSONObject.quote(part)) }
            }
            if (now - lastLevelLog > 3000) { lastLevelLog = now; Log.i(TAG, "уровень микрофона за 3 с: пик " + peak); peak = 0 }
            if (endpoint || now - lastVoice > ENDPOINT_SILENCE) {
                if (lastPartial.isNotEmpty()) {
                    val raw = rawResult(rec)
                    val text = words(raw)
                    val conf = confidence(raw)
                    if (text.isNotEmpty()) {
                        when {
                            conf < MIN_CONF -> Log.i(TAG, "фраза отброшена, уверенность " + conf + ": " + text)
                            isEcho(text) -> Log.i(TAG, "эхо нашего голоса — пропущено: " + text)
                            else -> { Log.i(TAG, "принято: " + text + " (уверенность " + conf + ")"); send("onText", JSONObject.quote(text)) }
                        }
                    }
                    lastPartial = ""
                } else {
                    try { rec.reset() } catch (e: Exception) { }
                }
                lastVoice = now
            }
        }
    }

    /** Понижение частоты до 16000 Гц простым усреднением соседних отсчётов. */
    private fun downsample(src: ShortArray, count: Int, rate: Int): ShortArray {
        val ratio = rate.toDouble() / TARGET
        val outLen = (count / ratio).toInt().coerceAtLeast(1)
        val out = ShortArray(outLen)
        for (i in 0 until outLen) {
            val from = (i * ratio).toInt()
            val to = ((i + 1) * ratio).toInt().coerceAtMost(count)
            var sum = 0L; var cnt = 0
            var j = from
            while (j < to) { sum += src[j].toInt(); cnt++; j++ }
            out[i] = (if (cnt > 0) sum / cnt else 0L).toShort()
        }
        return out
    }

    private fun partialOf(rec: Recognizer): String = try { words(rec.partialResult) } catch (e: Exception) { "" }

    private fun rawResult(rec: Recognizer): String = try { rec.result } catch (e: Exception) { "" }

    /** Уверенность распознавания: у выдуманных шумом слов она обычно низкая. */
    private fun confidence(json: String): Double = try { JSONObject(json).optDouble("conf", 1.0) } catch (e: Exception) { 1.0 }

    /** Vosk отдаёт JSON: итог фразы — в поле result (список слов), недоговорённое — в partial. */
    private fun words(json: String): String {
        return try {
            val o = JSONObject(json)
            val partial = o.optString("partial")
            if (partial.isNotBlank()) return partial.trim()
            val text = o.optString("text")
            if (text.isNotBlank()) return text.trim()
            val arr = o.optJSONArray("result") ?: o.optJSONArray("alternatives") ?: return ""
            val sb = StringBuilder()
            for (i in 0 until arr.length()) sb.append(arr.getJSONObject(i).optString("word")).append(' ')
            sb.toString().trim()
        } catch (e: Exception) { "" }
    }

    private fun send(what: String, arg: String) {
        ui.post { activity.js("window.AndroidVoice && window.AndroidVoice." + what + "(" + arg + ")") }
    }

    private fun fail(msg: String) { send("onError", JSONObject.quote(msg)) }

    /** Результат замера одного режима микрофона. */
    private data class Mode(val src: Int, val rate: Int, val peak: Int, val clip: Double)
}
