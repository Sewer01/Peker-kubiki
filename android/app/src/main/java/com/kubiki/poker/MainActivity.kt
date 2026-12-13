package com.kubiki.poker

import android.annotation.SuppressLint
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.util.Log
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.FrameLayout
import java.util.Locale

/**
 * Игра та же, что на компьютере: страницы из assets/web. Здесь только оболочка —
 * офлайн-распознавание Vosk, голосовой ответ программы, разрешение на микрофон
 * и второе «окно» кубиков. Фрейм этот WebView открывать не позволяет (файл внутри
 * файла), поэтому кубики живут вторым полноэкранным WebView поверх таблицы,
 * а переключаются свайпом в любую сторону.
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private lateinit var dice: WebView
    private var diceShown = false
    private var diceLoaded = false              // страницу кубиков грузим при первом показе
    private var diceReady = false
    private var pendingDice: String? = null     // что передать кубикам, когда они будут готовы
    private var pendingUpdate: Updater.Info? = null   // найденная новая версия
    private var downloading = false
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

        val root = FrameLayout(this)
        web = WebView(this)
        dice = WebView(this)
        val lp = FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
        root.addView(web, lp)
        root.addView(dice, lp)
        dice.visibility = View.GONE
        setContentView(root)

        setupPage(web, Bridge(), "AndroidBridge")
        setupPage(dice, DiceBridge(), "DiceBridge")

        // Свайп в любую сторону по горизонтали: таблица ⇄ кубики. Жест ловим здесь,
        // потому что внутри страницы он уходит в прокрутку и до кода не доходит.
        val swipe = GestureDetector(this, object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent) = true
            override fun onFling(e1: MotionEvent?, e2: MotionEvent, vx: Float, vy: Float): Boolean {
                val dx = e2.x - (e1?.x ?: 0f)
                val dy = e2.y - (e1?.y ?: 0f)
                if (Math.abs(dx) > 120 && Math.abs(dx) > 1.7 * Math.abs(dy)) { toggleDice(); return true }
                return false
            }
        })
        val touch = View.OnTouchListener { _, ev -> swipe.onTouchEvent(ev); false }
        web.setOnTouchListener(touch)
        dice.setOnTouchListener(touch)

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
            tts?.setOnUtteranceProgressListener(object : android.speech.tts.UtteranceProgressListener() {
                override fun onStart(id: String?) { }
                override fun onDone(id: String?) { if (id == "game") ui.post { voice?.endSpoken(); voice?.setPaused(false) } }
                override fun onError(id: String?) { if (id == "game") ui.post { voice?.setPaused(false) } }
                override fun onError(id: String?, code: Int) { if (id == "game") ui.post { voice?.setPaused(false) } }
            })
        }
        askMic()

        Thread {
            val dir = VoiceBridge.modelDir(this)
            modelReady = dir != null
            js("window.AndroidVoice && window.AndroidVoice.onModel(" + (if (modelReady) "true" else "false") + ")")
        }.start()

        web.loadUrl("file:///android_asset/web/index.html")
        checkUpdate(false)                      // молча: если есть новая версия — страница сама предложит
    }

    /** Общие настройки страницы: скрипты, хранилище, журнал в logcat, мост под именем [bridgeName]. */
    @SuppressLint("SetJavaScriptEnabled")
    private fun setupPage(w: WebView, bridge: Any, bridgeName: String) {
        w.settings.javaScriptEnabled = true
        w.settings.domStorageEnabled = true              // партии живут в localStorage WebView
        w.settings.allowFileAccess = true
        w.settings.mediaPlaybackRequiresUserGesture = false
        w.setBackgroundColor(0xFF101A16.toInt())
        w.addJavascriptInterface(bridge, bridgeName)
        w.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                Log.i(TAG, (if (w === dice) "кубики: " else "") + m.message() + " (стр." + m.lineNumber() + ")")
                return true
            }
        }
        if (w === dice) {
            w.webViewClient = object : android.webkit.WebViewClient() {
                override fun onPageFinished(view: WebView, url: String) {
                    diceReady = true
                    pendingDice?.let { push(it); pendingDice = null }
                }
            }
        }
    }

    private fun toggleDice() { if (diceShown) hideDice() else showDice() }

    private fun showDice() {
        // Скрытая страница не получает кадров анимации, поэтому грузим её только
        // когда показываем: иначе бросок стартует и зависает на середине.
        if (!diceLoaded) { diceLoaded = true; dice.loadUrl("file:///android_asset/web/dice.html") }
        diceShown = true
        dice.visibility = View.VISIBLE
        dice.resumeTimers()
        dice.onResume()
        js("window.diceOpened && window.diceOpened()")
        pendingDice?.let { push(it); pendingDice = null }
    }

    private fun hideDice() {
        diceShown = false
        dice.visibility = View.GONE
        js("window.diceClosed && window.diceClosed()")
    }

    /** Передать сообщение в страницу кубиков (или отложить, если она ещё не готова). */
    private fun push(json: String) {
        if (!diceReady) { pendingDice = json; return }
        val code = "window.dicePush && dicePush(" + quote(json) + ")"
        dice.post { dice.evaluateJavascript(code, null) }
    }

    private fun quote(s: String): String = "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'"

    fun js(code: String) { web.post { web.evaluateJavascript(code, null) } }

    private fun notifyUpdate(json: String) { js("window.onUpdate && onUpdate(" + json + ")") }

    /** Спрашивает GitHub про последний релиз. manual = true, когда нажали кнопку. */
    private fun checkUpdate(manual: Boolean) {
        val current = try { packageManager.getPackageInfo(packageName, 0).versionName ?: "0" } catch (e: Exception) { "0" }
        Thread {
            val info = Updater.check(current)
            runOnUiThread {
                if (info == null) {
                    if (manual) notifyUpdate(if (Updater.lastWhy == "network") "{\"state\":\"offline\"}" else "{\"state\":\"latest\"}")
                    return@runOnUiThread
                }
                pendingUpdate = info
                notifyUpdate("{\"state\":\"found\",\"version\":\"" + info.version + "\",\"size\":" + info.size + "}")
            }
        }.start()
    }

    /** Скачивает APK, проверяет подпись и запускает установку. */
    private fun downloadUpdate() {
        val info = pendingUpdate ?: return
        if (downloading) return
        downloading = true
        Thread {
            val file = Updater.download(info.url, info.size) { pct ->
                runOnUiThread { js("window.onUpdateProgress && onUpdateProgress(" + pct + ")") }
            }
            val ver = if (file == null) null else Updater.verifyApk(this, file)
            runOnUiThread {
                downloading = false
                if (file == null) { notifyUpdate("{\"state\":\"error\",\"why\":\"download\"}"); return@runOnUiThread }
                if (ver == null) { notifyUpdate("{\"state\":\"error\",\"why\":\"signature\"}"); return@runOnUiThread }
                notifyUpdate("{\"state\":\"ready\"}")
                if (!Updater.install(this)) notifyUpdate("{\"state\":\"error\",\"why\":\"install\"}")
            }
        }.start()
    }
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

    // «Назад»: сначала закрыть кубики и вернуться к таблице, иначе — свернуть игру
    override fun onBackPressed() {
        if (diceShown) { hideDice(); return }
        moveTaskToBack(true)
    }

    /** Мост страницы таблицы. */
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
                voice?.noteSpoken(text)
                if (ttsRu) {
                    tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "game")
                    // Основной способ вернуться к слушанию — сообщение движка, что голос договорил;
                    // этот таймер остаётся только страховкой, поэтому с большим запасом.
                    ui.postDelayed({ voice?.setPaused(false) }, 2500L + text.length * 140L)
                } else {
                    clips?.stop()
                    val ms = clips?.speak(text) ?: 0L
                    ui.postDelayed({ voice?.endSpoken(); voice?.setPaused(false) }, ms + 250L)
                }
            }
        }

        @JavascriptInterface
        fun hasVoice(): Boolean = modelReady

        @JavascriptInterface
        fun note(text: String) { Log.i(TAG, text) }

        @JavascriptInterface
        fun showDice() { runOnUiThread { this@MainActivity.showDice() } }

        @JavascriptInterface
        fun hideDice() { runOnUiThread { this@MainActivity.hideDice() } }

        /** Таблица сообщает кубикам, кто ходит, что закрыто и что подсветить. */
        @JavascriptInterface
        fun pushDice(json: String) { runOnUiThread { this@MainActivity.push(json) } }

        @JavascriptInterface
        fun version(): String = try { packageManager.getPackageInfo(packageName, 0).versionName ?: "?" } catch (e: Exception) { "?" }

        @JavascriptInterface
        fun checkUpdate() { this@MainActivity.checkUpdate(true) }

        @JavascriptInterface
        fun downloadUpdate() { this@MainActivity.downloadUpdate() }
    }

    /** Мост страницы кубиков: пересылает команды в таблицу и умеет закрываться. */
    inner class DiceBridge {
        @JavascriptInterface
        fun send(json: String) { js("window.diceCmd && window.diceCmd(" + quote(json) + ")") }

        @JavascriptInterface
        fun close() { runOnUiThread { this@MainActivity.hideDice() } }

        /** Кубикам нужен ответ таблицы, если они открылись раньше, чем пришли данные. */
        @JavascriptInterface
        fun askSync() { js("window.diceSync && window.diceSync()") }

        @JavascriptInterface
        fun note(text: String) { Log.i(TAG, "кубики: " + text) }
    }

    companion object { const val TAG = "PokerKubiki" }
}
