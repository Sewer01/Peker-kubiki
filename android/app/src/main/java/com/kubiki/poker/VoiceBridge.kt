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
 * Здесь перебираются источник и частота, выбирается тот, где микрофон действительно
 * даёт сигнал, при необходимости частота понижается до 16000 Гц.
 */
class VoiceBridge(private val activity: MainActivity) {

    private var recognizer: Recognizer? = null
    private var model: Model? = null
    private val ui = Handler(Looper.getMainLooper())
    @Volatile private var paused = false
    @Volatile private var running = false
    @Volatile private var resumeAt = 0L            // до этого времени ещё звучит голос программы
    @Volatile private var droppedPartial = false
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
        private val RATES = intArrayOf(16000, 44100, 48000)
        private const val TARGET = 16000
        private const val MIN_CONF = 0.35                    // ниже этой уверенности фразу не принимаем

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

    /** На время озвучки перестаём слушать: иначе программа слышит саму себя и несёт лишнее. */
    fun setPaused(paused: Boolean) {
        this.paused = paused
        if (!paused) {
            // Паузу снимают по таймеру, а голос программы может ещё звучать: даём
            // полсекунды на договорить и сбрасываем распознаватель, чтобы обрывок
            // собственной фразы не превратился в команду.
            resumeAt = System.currentTimeMillis() + 700
            droppedPartial = true
        }
    }

    fun stop() { stopQuiet(); send("onState", "false") }

    private fun stopQuiet() {
        running = false
        try { worker?.join(400) } catch (e: Exception) { }
        worker = null
        try { recognizer?.close() } catch (e: Exception) { }
        recognizer = null
    }

    /** Перебирает режимы микрофона и выбирает тот, где есть живой сигнал. */
    private fun loop(rec: Recognizer) {
        for (src in SOURCES) {
            for (rate in RATES) {
                if (!running) return
                val minBuf = try {
                    AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
                } catch (e: Exception) { continue }
                if (minBuf <= 0) continue
                val bufBytes = maxOf(minBuf, rate / 4 * 2)
                val ar = try {
                    AudioRecord(src, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, bufBytes)
                } catch (e: Exception) { continue }
                if (ar.state != AudioRecord.STATE_INITIALIZED) { try { ar.release() } catch (e: Exception) { }; continue }

                val buf = ShortArray(bufBytes / 2)
                try { ar.startRecording() } catch (e: Exception) { try { ar.release() } catch (e2: Exception) { }; continue }

                // Полсекунды смотрим, есть ли в потоке живой сигнал и не режет ли он на краях
                var peak = 0; var ms = 0; var clipped = 0
                while (running && ms < 700) {
                    val n = ar.read(buf, 0, buf.size)
                    if (n <= 0) break
                    for (i in 0 until n) {
                        val v = abs(buf[i].toInt())
                        if (v > peak) peak = v
                        if (v >= 32700) clipped++
                    }
                    ms += n * 1000 / rate
                }
                val clipRatio = if (ms > 0) clipped.toDouble() / (ms * rate / 1000.0) else 0.0
                Log.i(TAG, "микрофон: источник=" + src + " частота=" + rate + " пик=" + peak +
                    " клиппинг=" + Math.round(clipRatio * 1000) / 10.0 + "%")
                if (peak < 120 || clipRatio > 0.03) {          // тишина или резаный звук — пробуем следующий режим
                    try { ar.stop() } catch (e: Exception) { }
                    try { ar.release() } catch (e: Exception) { }
                    continue
                }
                send("onState", "true")
                feed(rec, ar, buf, rate, peak)
                try { ar.stop() } catch (e: Exception) { }
                try { ar.release() } catch (e: Exception) { }
                return
            }
        }
        Log.e(TAG, "не нашёлся ни один режим микрофона со звуком")
        send("onState", "false")
        fail("микрофон не передаёт звук — проверьте, не закрыт ли он другим приложением")
    }

    /** Основной цикл: кадры в распознаватель, частичные и итоговые фразы на страницу. */
    private fun feed(rec: Recognizer, ar: AudioRecord, buf: ShortArray, rate: Int, startPeak: Int) {
        var lastPartial = ""
        var lastVoice = System.currentTimeMillis()
        var lastPartialPoll = 0L
        var lastLevelLog = 0L
        var peak = 0
        while (running) {
            val n = ar.read(buf, 0, buf.size)
            if (n <= 0) { if (!running) break else continue }
            if (paused) continue
            if (System.currentTimeMillis() < resumeAt) {         // программа ещё договаривает
                if (droppedPartial) {
                    droppedPartial = false
                    lastPartial = ""
                    try { rec.reset() } catch (e: Exception) { }
                }
                continue
            }
            val pcm = if (rate == TARGET) buf.copyOfRange(0, n) else downsample(buf, n, rate)
            for (i in pcm.indices) { val a = abs(pcm[i].toInt()); if (a > peak) peak = a }
            rec.acceptWaveForm(pcm, pcm.size)
            val now = System.currentTimeMillis()
            if (peak > 1200) lastVoice = now
            if (now - lastPartialPoll > 200) {
                lastPartialPoll = now
                val part = partialOf(rec)
                if (part.isNotEmpty() && part != lastPartial) { lastPartial = part; lastVoice = now; send("onPartial", JSONObject.quote(part)) }
            }
            if (now - lastLevelLog > 3000) {
                lastLevelLog = now
                Log.i(TAG, "уровень микрофона за 3 с: пик " + peak)
                peak = 0
            }
            // Тишина после фразы — забираем итог; длинная тишина без фразы — сбрасываем
            if (now - lastVoice > 700) {
                if (lastPartial.isNotEmpty()) {
                    val raw = rawResult(rec)
                    val text = words(raw)
                    val conf = confidence(raw)
                    if (text.isNotEmpty()) {
                        if (conf >= MIN_CONF) send("onText", JSONObject.quote(text))
                        else Log.i(TAG, "фраза отброшена, уверенность " + conf + ": " + text)
                    }
                    lastPartial = ""
                } else if (now - lastVoice > 3000) {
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
}
