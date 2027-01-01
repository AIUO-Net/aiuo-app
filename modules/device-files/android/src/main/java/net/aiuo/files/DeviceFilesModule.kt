package net.aiuo.files

import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File

private const val DEFAULT_MAX_READ_BYTES = 512 * 1024
private const val DEFAULT_MAX_ENTRIES = 200
private const val MAX_ATTACHMENT_BYTES = 12 * 1024 * 1024
private const val MAX_TEXT_ATTACHMENT_BYTES = 256 * 1024
private const val REQ_PICK_ATTACHMENT = 48129

private fun isBinaryPrefix(bytes: ByteArray): Boolean {
  val limit = minOf(bytes.size, 4096)
  for (i in 0 until limit) {
    if (bytes[i].toInt() == 0) return true
  }
  return false
}

class DeviceFilesModule : Module() {
  private var pendingPickPromise: Promise? = null
  private var pendingPickKind: String = "file"

  private fun documentsDir(): File {
    val ctx = appContext.reactContext
    val ext = ctx?.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS)
    val target = ext ?: ctx?.filesDir ?: File("/data/local/tmp")
    if (!target.exists()) target.mkdirs()
    return target
  }

  private fun externalRoot(): File = Environment.getExternalStorageDirectory()

  private fun hasAllFilesAccess(): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      Environment.isExternalStorageManager()
    } else {
      externalRoot().canWrite()
    }
  }

  private fun resolvePath(rawPath: String): File {
    val trimmed = rawPath.trim()
    val lower = trimmed.lowercase()
    return when {
      lower == "device://documents" || lower == "device://documents/" -> documentsDir()
      lower.startsWith("device://documents/") -> File(documentsDir(), trimmed.substring("device://documents/".length))
      lower == "device://sdcard" || lower == "device://sdcard/" -> externalRoot()
      lower.startsWith("device://sdcard/") -> File(externalRoot(), trimmed.substring("device://sdcard/".length))
      trimmed.startsWith("/sdcard/") -> File(externalRoot(), trimmed.removePrefix("/sdcard/"))
      trimmed == "/sdcard" -> externalRoot()
      trimmed.startsWith("/") -> File(trimmed)
      else -> File(documentsDir(), trimmed)
    }.canonicalFile
  }

  override fun definition() = ModuleDefinition {
    Name("AiuoDeviceFiles")

    AsyncFunction("getStatus") {
      val docs = documentsDir().absolutePath
      val ext = externalRoot().absolutePath
      val granted = hasAllFilesAccess()
      val folders = mutableListOf(
        mapOf("id" to "documents", "name" to "AIUO Documents", "path" to docs),
      )
      if (granted) {
        folders.add(mapOf("id" to "sdcard", "name" to "Internal Storage (/sdcard)", "path" to ext))
      }
      mapOf(
        "platform" to "android",
        "documentsPath" to docs,
        "externalStoragePath" to ext,
        "allFilesGranted" to granted,
        "authorizedFolders" to folders,
      )
    }

    AsyncFunction("requestAllFilesPermission") {
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val intent = try {
          Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION).apply {
            data = Uri.parse("package:${ctx.packageName}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
        } catch (_: Throwable) {
          Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
        }
        try {
          ctx.startActivity(intent)
        } catch (_: Throwable) {
          val fallback = Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          ctx.startActivity(fallback)
        }
        return@AsyncFunction true
      }
      val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
        data = Uri.parse("package:${ctx.packageName}")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      ctx.startActivity(intent)
      true
    }

    AsyncFunction("pickFolder") {
      // Android uses All-Files permission rather than iOS security-scoped folder bookmarks.
      mapOf("ok" to false, "error" to "Use requestAllFilesPermission on Android")
    }

    AsyncFunction("removeFolder") { _: String ->
      false
    }

    AsyncFunction("listDir") { rawPath: String, maxEntries: Int? ->
      try {
        val dir = resolvePath(rawPath)
        if (!dir.exists()) return@AsyncFunction mapOf("ok" to false, "error" to "Directory not found: ${dir.path}", "entries" to emptyList<Any>())
        if (!dir.isDirectory) return@AsyncFunction mapOf("ok" to false, "error" to "Not a directory: ${dir.path}", "entries" to emptyList<Any>())
        val limit = (maxEntries ?: DEFAULT_MAX_ENTRIES).coerceIn(1, 500)
        val children = dir.listFiles()
          ?: return@AsyncFunction mapOf("ok" to false, "error" to "Permission denied reading directory: ${dir.path}", "entries" to emptyList<Any>())
        val sorted = children.sortedWith(compareByDescending<File> { it.isDirectory }.thenBy { it.name.lowercase() })
        val entries = sorted.take(limit).map { file ->
          mapOf(
            "name" to file.name,
            "path" to file.absolutePath,
            "isDirectory" to file.isDirectory,
            "size" to if (file.isDirectory) 0L else file.length(),
            "modifiedAt" to file.lastModified(),
          )
        }
        mapOf(
          "ok" to true,
          "path" to dir.absolutePath,
          "truncated" to (sorted.size > limit),
          "entries" to entries,
        )
      } catch (e: Throwable) {
        mapOf("ok" to false, "error" to (e.message ?: "Failed to list directory"), "entries" to emptyList<Any>())
      }
    }

    AsyncFunction("readFile") { rawPath: String, maxBytes: Int? ->
      try {
        val file = resolvePath(rawPath)
        if (!file.exists()) return@AsyncFunction mapOf("ok" to false, "error" to "File not found: ${file.path}")
        if (file.isDirectory) return@AsyncFunction mapOf("ok" to false, "error" to "Path is a directory: ${file.path}")
        val cap = (maxBytes ?: DEFAULT_MAX_READ_BYTES).coerceIn(1024, 2 * 1024 * 1024)
        val total = file.length()
        val toRead = minOf(total, cap.toLong()).toInt()
        val buf = ByteArray(toRead)
        file.inputStream().use { input ->
          var off = 0
          while (off < toRead) {
            val n = input.read(buf, off, toRead - off)
            if (n <= 0) break
            off += n
          }
        }
        if (isBinaryPrefix(buf)) {
          return@AsyncFunction mapOf("ok" to false, "error" to "Binary file cannot be read as text (${total} bytes)")
        }
        mapOf(
          "ok" to true,
          "path" to file.absolutePath,
          "content" to String(buf, Charsets.UTF_8),
          "size" to total,
          "truncated" to (total > cap),
        )
      } catch (e: Throwable) {
        mapOf("ok" to false, "error" to (e.message ?: "Failed to read file"))
      }
    }

    AsyncFunction("writeFile") { rawPath: String, content: String ->
      try {
        val file = resolvePath(rawPath)
        file.parentFile?.let { if (!it.exists()) it.mkdirs() }
        file.writeText(content, Charsets.UTF_8)
        mapOf("ok" to true, "path" to file.absolutePath, "size" to file.length())
      } catch (e: Throwable) {
        mapOf("ok" to false, "error" to (e.message ?: "Failed to write file"))
      }
    }

    AsyncFunction("deleteFile") { rawPath: String ->
      try {
        val file = resolvePath(rawPath)
        if (!file.exists()) return@AsyncFunction mapOf("ok" to false, "error" to "Path not found: ${file.path}")
        val deleted = if (file.isDirectory) file.deleteRecursively() else file.delete()
        mapOf("ok" to deleted, "path" to file.absolutePath, "error" to if (deleted) "" else "Failed to delete ${file.path}")
      } catch (e: Throwable) {
        mapOf("ok" to false, "error" to (e.message ?: "Failed to delete"))
      }
    }

    AsyncFunction("mkdir") { rawPath: String ->
      try {
        val dir = resolvePath(rawPath)
        val ok = dir.exists() || dir.mkdirs()
        mapOf("ok" to ok, "path" to dir.absolutePath)
      } catch (e: Throwable) {
        mapOf("ok" to false, "error" to (e.message ?: "Failed to create directory"))
      }
    }

    AsyncFunction("saveImageToPhotos") { base64Data: String, mimeType: String?, fileName: String? ->
      try {
        val ctx = appContext.reactContext
          ?: return@AsyncFunction mapOf("ok" to false, "error" to "React context unavailable")
        val bytes = Base64.decode(base64Data, Base64.DEFAULT)
        if (bytes.isEmpty()) {
          return@AsyncFunction mapOf("ok" to false, "error" to "Invalid image data")
        }
        val mime = if (!mimeType.isNullOrBlank() && mimeType.startsWith("image/", ignoreCase = true)) {
          mimeType
        } else {
          "image/png"
        }
        val ext = when (mime.lowercase()) {
          "image/jpeg", "image/jpg" -> "jpg"
          "image/webp" -> "webp"
          "image/gif" -> "gif"
          else -> "png"
        }
        val displayName = if (!fileName.isNullOrBlank()) fileName else "AIUO_${System.currentTimeMillis()}.$ext"

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          val resolver = ctx.contentResolver
          val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, displayName)
            put(MediaStore.Images.Media.MIME_TYPE, mime)
            put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/AIUO")
            put(MediaStore.Images.Media.IS_PENDING, 1)
          }
          val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
            ?: return@AsyncFunction mapOf("ok" to false, "error" to "Failed to create MediaStore entry")
          try {
            resolver.openOutputStream(uri)?.use { stream ->
              stream.write(bytes)
              stream.flush()
            } ?: throw IllegalStateException("Could not open MediaStore output stream")
            val done = ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }
            resolver.update(uri, done, null, null)
            mapOf("ok" to true, "uri" to uri.toString())
          } catch (e: Throwable) {
            resolver.delete(uri, null, null)
            throw e
          }
        } else {
          @Suppress("DEPRECATION")
          val pictures = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES)
          val dir = File(pictures, "AIUO")
          if (!dir.exists() && !dir.mkdirs()) {
            return@AsyncFunction mapOf("ok" to false, "denied" to true, "error" to "Cannot create Pictures/AIUO directory")
          }
          val target = File(dir, displayName)
          target.writeBytes(bytes)
          MediaScannerConnection.scanFile(ctx, arrayOf(target.absolutePath), arrayOf(mime), null)
          mapOf("ok" to true, "path" to target.absolutePath)
        }
      } catch (e: SecurityException) {
        mapOf("ok" to false, "denied" to true, "error" to (e.message ?: "Storage permission denied"))
      } catch (e: Throwable) {
        mapOf("ok" to false, "error" to (e.message ?: "Failed to save image"))
      }
    }

    AsyncFunction("pickAttachment") { kind: String?, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.resolve(mapOf("ok" to false, "error" to "No active activity"))
        return@AsyncFunction
      }
      pendingPickPromise?.resolve(mapOf("ok" to false, "cancelled" to true))
      pendingPickPromise = promise
      pendingPickKind = if (kind == "image") "image" else "file"
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = if (pendingPickKind == "image") "image/*" else "*/*"
      }
      try {
        activity.startActivityForResult(intent, REQ_PICK_ATTACHMENT)
      } catch (e: Throwable) {
        pendingPickPromise = null
        promise.resolve(mapOf("ok" to false, "error" to (e.message ?: "Failed to open picker")))
      }
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != REQ_PICK_ATTACHMENT) return@OnActivityResult
      val promise = pendingPickPromise ?: return@OnActivityResult
      pendingPickPromise = null
      val ctx = appContext.reactContext
      val uri = payload.data?.data
      if (payload.resultCode != Activity.RESULT_OK || uri == null || ctx == null) {
        promise.resolve(mapOf("ok" to false, "cancelled" to true))
        return@OnActivityResult
      }
      try {
        val resolver = ctx.contentResolver
        var displayName = "attachment"
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
          if (cursor.moveToFirst()) {
            val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (idx >= 0) {
              val found = cursor.getString(idx)
              if (!found.isNullOrBlank()) displayName = found
            }
          }
        }
        val mimeType = resolver.getType(uri) ?: if (pendingPickKind == "image") "image/jpeg" else "application/octet-stream"
        val out = ByteArrayOutputStream()
        var tooLarge = false
        resolver.openInputStream(uri)?.use { input ->
          val buf = ByteArray(16 * 1024)
          var total = 0
          while (true) {
            val n = input.read(buf)
            if (n <= 0) break
            total += n
            if (total > MAX_ATTACHMENT_BYTES) {
              tooLarge = true
              break
            }
            out.write(buf, 0, n)
          }
        } ?: run {
          promise.resolve(mapOf("ok" to false, "error" to "Cannot read selected file"))
          return@OnActivityResult
        }
        if (tooLarge) {
          promise.resolve(mapOf("ok" to false, "error" to "File exceeds 12 MB limit"))
          return@OnActivityResult
        }
        val bytes = out.toByteArray()
        val isImage = mimeType.startsWith("image/", ignoreCase = true)
        val result = mutableMapOf<String, Any>(
          "ok" to true,
          "kind" to if (isImage) "image" else "file",
          "name" to displayName,
          "mimeType" to mimeType,
          "size" to bytes.size,
          "base64" to Base64.encodeToString(bytes, Base64.NO_WRAP),
        )
        if (!isImage && bytes.size <= MAX_TEXT_ATTACHMENT_BYTES && !isBinaryPrefix(bytes)) {
          result["textContent"] = String(bytes, Charsets.UTF_8)
        }
        promise.resolve(result)
      } catch (e: Throwable) {
        promise.resolve(mapOf("ok" to false, "error" to (e.message ?: "Failed to read attachment")))
      }
    }
  }
}
