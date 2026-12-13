package com.kubiki.poker

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.UriMatcher
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import java.io.File

/**
 * Отдаёт скачанный установочный файл пакетному установщику.
 * На Android нельзя передать чужому приложению путь file:// — только content://,
 * поэтому для папки загрузок сделан маленький провайдер без внешних библиотек.
 */
class UpdateProvider : ContentProvider() {

    override fun onCreate(): Boolean {
        appContext = context?.applicationContext
        return true
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor? {
        if (matcher.match(uri) != APK) return null
        val file = apkFile() ?: return null
        if (!file.exists()) return null
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun getType(uri: Uri): String =
        if (matcher.match(uri) == APK) "application/vnd.android.package-archive" else "*/*"

    override fun query(uri: Uri, projection: Array<out String>?, selection: String?,
                       selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

    override fun update(uri: Uri, values: ContentValues?, selection: String?,
                        selectionArgs: Array<out String>?): Int = 0

    companion object {
        const val AUTHORITY = "com.kubiki.poker.updates"
        private const val APK = 1

        private val matcher = UriMatcher(UriMatcher.NO_MATCH).apply { addURI(AUTHORITY, "update.apk", APK) }

        @Volatile private var appContext: Context? = null

        /** Файл, который скачивает Updater. */
        fun apkFile(): File? {
            val dir = appContext?.getExternalFilesDir(null) ?: return null
            return File(dir, "update.apk")
        }

        fun uri(): Uri = Uri.parse("content://$AUTHORITY/update.apk")
    }
}
