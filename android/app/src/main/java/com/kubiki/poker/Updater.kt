package com.kubiki.poker

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Самообновление из GitHub Releases. Проверяет последний релиз, скачивает APK
 * и открывает системную установку. Перед установкой файл проверяется: имя пакета
 * и отпечаток подписи должны совпадать с нашим ключом — иначе чужой файл не ставится.
 */
object Updater {

    private const val REPO = "Sewer01/Peker-kubiki"
    private const val API = "https://api.github.com/repos/$REPO/releases/latest"
    private const val APK_ASSET = "Poker-na-kubikah.apk"

    /** Отпечаток SHA-256 сертификата подписи релиза (тот же ключ, что и у установленной версии). */
    private const val CERT_SHA256 =
        "cc6c80703508666989ab292d8fc3b9a8265b2c8fd19c1f8915c7f8af9d7c35ad"

    class Info(val version: String, val url: String, val size: Long)

    /** Сравнение версий вида 1.0.3 : true, если a новее b. */
    fun newer(a: String, b: String): Boolean {
        val x = a.split('.').map { it.filter(Char::isDigit).toIntOrNull() ?: 0 }
        val y = b.split('.').map { it.filter(Char::isDigit).toIntOrNull() ?: 0 }
        for (i in 0 until maxOf(x.size, y.size)) {
            val p = x.getOrElse(i) { 0 }; val q = y.getOrElse(i) { 0 }
            if (p != q) return p > q
        }
        return false
    }

    /** Спрашивает GitHub о последнем релизе. Вызывать из фонового потока. */
    /** Почему проверка не удалась: "network" — GitHub недоступен, "" — обновлений нет. */
    @Volatile var lastWhy: String = ""

    fun check(currentVersion: String): Info? {
        lastWhy = ""
        return try {
            val body = fetch(API, null) ?: run { lastWhy = "network"; return null }
            val json = JSONObject(body)
            val tag = json.optString("tag_name").removePrefix("v")
            if (tag.isEmpty() || !newer(tag, currentVersion)) return null
            val assets = json.optJSONArray("assets")
            var url = ""; var size = 0L
            for (i in 0 until (assets?.length() ?: 0)) {
                val a = assets!!.getJSONObject(i)
                if (a.optString("name") == APK_ASSET) { url = a.optString("browser_download_url"); size = a.optLong("size"); break }
            }
            if (url.isEmpty()) null else Info(tag, url, size)
        } catch (e: Exception) { Log.w(TAG, "проверка обновления не удалась: " + e.message); lastWhy = "network"; null }
    }

    /** Скачивает APK с прогрессом в процентах. Вызывать из фонового потока. */
    fun download(url: String, expectedSize: Long, onProgress: (Int) -> Unit): File? {
        val file = UpdateProvider.apkFile() ?: return null
        try {
            if (file.exists()) file.delete()
            val conn = open(url)
            val total = if (expectedSize > 0) expectedSize else conn.contentLengthLong
            conn.inputStream.use { input -> FileOutputStream(file).use { output ->
                val buf = ByteArray(64 * 1024)
                var done = 0L; var lastPct = -1
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    output.write(buf, 0, n)
                    done += n
                    if (total > 0) {
                        val pct = (done * 100 / total).toInt().coerceAtMost(100)
                        if (pct != lastPct) { lastPct = pct; onProgress(pct) }
                    }
                }
                output.flush()
            } }
            conn.disconnect()
            if (total > 0 && file.length() != total) { Log.w(TAG, "размер скачанного не совпал: " + file.length() + " вместо " + total); file.delete(); return null }
            onProgress(100)
            return file
        } catch (e: Exception) {
            Log.w(TAG, "скачивание оборвалось: " + e.message)
            try { file.delete() } catch (ignored: Exception) { }
            return null
        }
    }

    /** Проверяет, что файл — наш APK, и возвращает его версию (иначе null). */
    fun verifyApk(ctx: Context, file: File): String? {
        return try {
            val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else 0
            val info = ctx.packageManager.getPackageArchiveInfo(file.absolutePath, flags) ?: return null
            if (info.packageName != "com.kubiki.poker") { Log.w(TAG, "в файле другой пакет: " + info.packageName); return null }
            val certs = ArrayList<ByteArray>()
            if (Build.VERSION.SDK_INT >= 28) {
                val ic = info.signingInfo
                if (ic != null) {
                    val list = if (ic.hasMultipleSigners()) ic.apkContentsSigners else ic.signingCertificateHistory
                    list?.forEach { certs.add(it.toByteArray()) }
                }
            } else {
                @Suppress("DEPRECATION")
                info.signatures?.forEach { certs.add(it.toByteArray()) }
            }
            if (certs.isEmpty()) return null
            val ok = certs.any { hex(sha256(it)) == CERT_SHA256 }
            if (!ok) { Log.w(TAG, "подпись файла не совпадает с нашим ключом"); return null }
            @Suppress("DEPRECATION")
            info.versionName ?: ""
        } catch (e: Exception) { Log.w(TAG, "не удалось проверить файл: " + e.message); null }
    }

    /** Открывает системную установку скачанного файла. */
    fun install(ctx: Context): Boolean {
        return try {
            val file = UpdateProvider.apkFile() ?: return false
            if (!file.exists()) return false
            val intent = Intent(Intent.ACTION_VIEW)
            intent.setDataAndType(UpdateProvider.uri(), "application/vnd.android.package-archive")
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(intent)
            true
        } catch (e: Exception) { Log.w(TAG, "установка не запустилась: " + e.message); false }
    }

    private fun fetch(url: String, accept: String?): String? {
        val conn = open(url)
        if (accept != null) conn.setRequestProperty("Accept", accept)
        if (conn.responseCode !in 200..299) { conn.disconnect(); return null }
        val text = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        conn.disconnect()
        return text
    }

    private fun open(url: String): HttpURLConnection {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 15000
        conn.readTimeout = 30000
        conn.instanceFollowRedirects = true
        conn.setRequestProperty("User-Agent", "PokerNaKubikah")           // без него GitHub отвечает 403
        conn.setRequestProperty("Accept", "application/vnd.github+json")
        return conn
    }

    private fun sha256(bytes: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(bytes)

    private fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }

    private const val TAG = "PokerKubiki"
}
