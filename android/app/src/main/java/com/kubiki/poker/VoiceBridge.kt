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
        val dir = modelDir(activity)
        if (dir == null) { fail("Модель распознавания не найдена в установочном пакете") ; return }
        try {
            if (model == null) model = Model(dir.absolutePath)
            val rec = Recognizer(model!!, 16000.0f)
            if (grammar.isNotBlank()) rec.setGrammar(grammar)
            recognizer = rec
            val s = SpeechService(rec, 16000.0f)
            service = s
            s.startListening(this)
            send("onState", "true")
        } catch (e: Exception) {
            Log.e("PokerKubiki", "не удалось начать слушать: " + e.message)
            fail(e.message ?: "микрофон недоступен")
        }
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

    /** Vosk отдаёт JSON со словами; собираем их в одну строку. */
    private fun words(json: String): String {
        return try {
            val o = JSONObject(json)
            val arr = o.optJSONArray("result") ?: o.optJSONArray("alternatives") ?: return ""
            val sb = StringBuilder()
            for (i in 0 until arr.length()) sb.append(arr.getJSONObject(i).optString("word")).append(' ')
            sb.toString().trim().lowercase()
        } catch (e: Exception) { "" }
    }

    private fun send(what: String, arg: String) {
        ui.post { activity.js("window.AndroidVoice && window.AndroidVoice." + what + "(" + arg + ")") }
    }

    private fun fail(msg: String) { send("onError", JSONObject.quote(msg)) }

    override fun onPartialResult(text: String) {
        val t = words(text)
        if (t.isNotEmpty()) send("onPartial", JSONObject.quote(t))
    }

    override fun onResult(text: String) {
        val t = words(text)
        if (t.isNotEmpty()) send("onText", JSONObject.quote(t))
    }

    override fun onFinalResult(text: String) { }
    override fun onTimeout() { }
    override fun onError(e: Exception) { fail(e.message ?: "ошибка распознавания") }
}