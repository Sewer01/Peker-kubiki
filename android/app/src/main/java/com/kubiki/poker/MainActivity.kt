package com.kubiki.poker

import android.annotation.SuppressLint
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.util.Log
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import java.util.Locale

/**
 * Игра та же, что на компьютере: страница из assets/web. Здесь только оболочка —
 * офлайн-распознавание Vosk, голосовой ответ программы и разрешение на микрофон.
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private var tts: TextToSpeech? = null
    private var voice: VoiceBridge? = null
    private var clips: ClipVoice? = null
    @Volatile private var ttsRu = false
    private val ui = Handler(Looper.getMainLooper())
    @Volatile private var modelReady = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        actionBar?.hide()

        web = WebView(this)
        setContentView(web)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true              // партии живут в localStorage WebView
        web.settings.mediaPlaybackRequiresUserGesture = false
        web.setBackgroundColor(0xFF101A16.toInt())
        web.addJavascriptInterface(Bridge(), "AndroidBridge")
        web.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                Log.i(TAG, m.message() + " (стр." + m.lineNumber() + ")")
                return true
            }
        }

        tts = TextToSpeech(this) { status ->
            val ok = status == TextToSpeech.SUCCESS
            val ru: Int = if (ok) (tts?.isLanguageAvailable(Locale("ru", "RU")) ?: -99) else -99
            Log.i(TAG, "ТТС: движок " + if (ok) { "есть" } else { "НЕ ДОСТУПЕН (код " + status + ")" } +
                "; русский язык: " + when (ru) {
                    TextToSpeech.LANG_AVAILABLE, TextToSpeech.LANG_COUNTRY_AVAILABLE -> "поддерживается"
                    TextToSpeech.LANG_MISSING_DATA -> "не хватает данных голоса"
                    TextToSpeech.LANG_NOT_SUPPORTED -> "не поддерживается"
                    else -> "не определён (" + ru + ")"
                })
            if (ru >= 0) { ttsRu = true; tts?.language = Locale("ru", "RU") } else { clips = ClipVoice(this@MainActivity) }
            js("window.AndroidVoice && window.AndroidVoice.onTts(" + (if (ru >= 0 || clips?.ready() == true) "true" else "false") + ")")
        }
        askMic()

        Thread {
            val dir = VoiceBridge.modelDir(this)
            modelReady = dir != null
            js("window.AndroidVoice && window.AndroidVoice.onModel(" + (if (modelReady) "true" else "false") + ")")
        }.start()

        web.loadUrl("file:///android_asset/web/index.html")
    }

    fun js(code: String) { web.post { web.evaluateJavascript(code, null) } }

    private fun askMic() {
        if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(android.Manifest.permission.RECORD_AUDIO), 7)
        }
    }

    override fun onDestroy() {
        try { voice?.stop() } catch (e: Exception) { }
        try { tts?.shutdown() } catch (e: Exception) { }
        super.onDestroy()
    }

    // «Назад» не убивает игру: партия остаётся открытой, как на компьютере
    override fun onBackPressed() { moveTaskToBack(true) }

    inner class Bridge {
        @JavascriptInterface
        fun startVoice(grammar: String) {
            runOnUiThread {
                askMic()
                if (voice == null) voice = VoiceBridge(this@MainActivity)
                voice!!.start(grammar)
            }
        }

        @JavascriptInterface
        fun stopVoice() { runOnUiThread { voice?.stop() } }

        @JavascriptInterface
        fun talk(text: String) {
            runOnUiThread {
                // Пока говорим — не слушаем, иначе программа распознаёт саму себя
                voice?.setPaused(true)
                if (ttsRu) {
                    tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "game")
                    ui.postDelayed({ voice?.setPaused(false) }, 800L + text.length * 65L)
                } else {
                    clips?.stop()
                    val ms = clips?.speak(text) ?: 0L
                    ui.postDelayed({ voice?.setPaused(false) }, ms + 250L)
                }
            }
        }

        @JavascriptInterface
        fun hasVoice(): Boolean = modelReady

        @JavascriptInterface
        fun note(text: String) { Log.i(TAG, text) }
    }

    companion object { const val TAG = "PokerKubiki" }
}