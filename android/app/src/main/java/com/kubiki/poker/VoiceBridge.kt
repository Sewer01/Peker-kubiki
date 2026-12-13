package com.kubiki.poker

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import org.vosk.android.RecognitionListener
import org.vosk.android.SpeechService
import java.io.File
import java.io.FileOutputStream

/** Слушает микрофон офлайн-моделью Vosk и передаёт фразы на страницу. */
class VoiceBridge(private val activity: MainActivity) : RecognitionListener {

    private var service: SpeechService? = null
    private var recognizer: Recognizer? = null
    private var model: Model? = null
    private val ui = Handler(Looper.getMainLooper())

    companion object {
        const val MODEL_DIR = "vosk-model-small-ru-0.22"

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
                    Log.e("PokerKubiki", "модель не распаковалась: " + e.message)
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
        // Модель грузится секунды, а при первом запуске ещё распаковывается — не вешаем на это экран
        send("onNote", org.json.JSONObject.quote("готовлю распознавание…"))
        Thread {
            val dir = modelDir(activity)
            if (dir == null) {
                Log.e("PokerKubiki", "модель не найдена")
                send("onState", "false")
                fail("модель распознавания не найдена в установочном пакете")
                return@Thread
            }
            try {
                if (model == null) {
                    val t0 = System.currentTimeMillis()
                    model = Model(dir.absolutePath)
                    Log.i("PokerKubiki", "модель загружена за " + (System.currentTimeMillis() - t0) + " мс")
                }
                val rec = Recognizer(model!!, 16000.0f)
                if (grammar.isNotBlank()) rec.setGrammar(grammar)
                recognizer = rec
                val s = SpeechService(rec, 16000.0f)
                service = s
                val started = s.startListening(this)
                Log.i("PokerKubiki", "слушание запущено: " + started)
                send("onState", "true")
            } catch (e: Exception) {
                Log.e("PokerKubiki", "не удалось начать слушать: " + e.message)
                send("onState", "false")
                fail(e.message ?: "микрофон недоступен")
            }
        }.start()
    }

    /** На время озвучки перестаём слушать: иначе программа слышит саму себя и несёт лишнее. */
    fun setPaused(paused: Boolean) {
        try { service?.setPause(paused) } catch (e: Exception) { Log.w("PokerKubiki", "пауза микрофона: " + e.message) }
    }

    fun stop() {
        stopQuiet()
        send("onState", "false")
    }

    private fun stopQuiet() {
        try { service?.stop() } catch (e: Exception) { }
        try { service?.shutdown() } catch (e: Exception) { }
        service = null
        try { recognizer?.close() } catch (e: Exception) { }
        recognizer = null
    }

    /**
 * Vosk отдаёт JSON: итог фразы — в поле result (список слов), недоговорённое — в partial,
 * а при пустой грамматике может прийти text. Раньше partial не разбирался, и экран
 * не показывал ничего, пока фраза не закончится.
 */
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

    override fun onPartialResult(text: String) {
        Log.d("PokerKubiki", "частично: " + text)
        val t = words(text)
        if (t.isNotEmpty()) send("onPartial", JSONObject.quote(t))
    }

    override fun onResult(text: String) {
        Log.i("PokerKubiki", "фраза: " + text)
        val t = words(text)
        if (t.isNotEmpty()) send("onText", JSONObject.quote(t))
    }

    override fun onFinalResult(text: String) { Log.i("PokerKubiki", "итог: " + text) }
    override fun onTimeout() { Log.d("PokerKubiki", "таймаут тишины") }
    override fun onError(e: Exception) { Log.e("PokerKubiki", "ошибка: " + e.message); fail(e.message ?: "ошибка распознавания") }
}