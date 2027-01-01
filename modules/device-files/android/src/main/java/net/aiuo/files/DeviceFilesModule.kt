package net.aiuo.files

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

private const val DEFAULT_MAX_READ_BYTES = 512 * 1024
private const val DEFAULT_MAX_ENTRIES = 200

private fun isBinaryPrefix(bytes: ByteArray): Boolean {
  val limit = minOf(bytes.size, 4096)
  for (i in 0 until limit) {
    if (bytes[i].toInt() == 0) return true
  }
  return false
}

class DeviceFilesModule : Module() {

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
  }
}
