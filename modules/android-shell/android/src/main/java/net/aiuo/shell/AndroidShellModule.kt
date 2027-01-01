package net.aiuo.shell

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

private const val MAX_STREAM_BYTES = 128 * 1024
private const val DEFAULT_TIMEOUT_MS = 30_000L
private const val MAX_TIMEOUT_MS = 120_000L
private const val MIN_TIMEOUT_MS = 1_000L

private val SU_CANDIDATES = listOf(
  "/system/bin/su",
  "/system/xbin/su",
  "/sbin/su",
  "/su/bin/su",
  "/data/adb/ksu/bin/su",
  "/data/adb/ap/bin/su",
  "/data/adb/magisk/su",
  "/vendor/bin/su",
)

private data class StreamCapture(val text: String, val truncated: Boolean)

private fun readBounded(stream: InputStream, maxBytes: Int): StreamCapture {
  val out = ByteArrayOutputStream()
  val buf = ByteArray(4096)
  var total = 0
  var truncated = false
  try {
    while (true) {
      val n = stream.read(buf)
      if (n <= 0) break
      if (total < maxBytes) {
        val take = minOf(n, maxBytes - total)
        out.write(buf, 0, take)
        total += take
        if (take < n) truncated = true
      } else {
        truncated = true
      }
    }
  } catch (_: Throwable) {
    // Process destroyed or stream closed on timeout.
  } finally {
    try {
      stream.close()
    } catch (_: Throwable) {
    }
  }
  return StreamCapture(out.toString("UTF-8"), truncated)
}

private fun findSuBinary(): String? {
  for (path in SU_CANDIDATES) {
    val file = File(path)
    if (file.exists() && file.canExecute()) return path
  }
  val envPath = System.getenv("PATH") ?: return null
  for (dir in envPath.split(":")) {
    if (dir.isBlank()) continue
    val file = File(dir, "su")
    if (file.exists() && file.canExecute()) return file.absolutePath
  }
  return null
}

private fun runProcess(
  argv: List<String>,
  cwd: String?,
  timeoutMs: Long,
): Map<String, Any> {
  val builder = ProcessBuilder(argv)
  if (!cwd.isNullOrBlank()) {
    val dir = File(cwd)
    if (dir.exists() && dir.isDirectory) {
      builder.directory(dir)
    }
  }

  val process = try {
    builder.start()
  } catch (e: Throwable) {
    return mapOf(
      "exitCode" to -1,
      "stdout" to "",
      "stderr" to (e.message ?: "Failed to start process"),
      "timedOut" to false,
      "truncated" to false,
    )
  }

  // Close stdin immediately so interactive commands never hang waiting for input.
  try {
    process.outputStream.close()
  } catch (_: Throwable) {
  }

  var stdoutCap = StreamCapture("", false)
  var stderrCap = StreamCapture("", false)
  val timedOut = AtomicBoolean(false)

  val tOut = Thread { stdoutCap = readBounded(process.inputStream, MAX_STREAM_BYTES) }
  val tErr = Thread { stderrCap = readBounded(process.errorStream, MAX_STREAM_BYTES) }
  tOut.start()
  tErr.start()

  val finished = try {
    process.waitFor(timeoutMs, TimeUnit.MILLISECONDS)
  } catch (_: InterruptedException) {
    Thread.currentThread().interrupt()
    false
  }

  if (!finished) {
    timedOut.set(true)
    process.destroyForcibly()
  }

  try {
    tOut.join(2_000)
    tErr.join(2_000)
  } catch (_: InterruptedException) {
    Thread.currentThread().interrupt()
  }

  val exitCode = if (timedOut.get()) {
    124
  } else {
    try {
      process.exitValue()
    } catch (_: Throwable) {
      -1
    }
  }

  return mapOf(
    "exitCode" to exitCode,
    "stdout" to stdoutCap.text,
    "stderr" to stderrCap.text,
    "timedOut" to timedOut.get(),
    "truncated" to (stdoutCap.truncated || stderrCap.truncated),
  )
}

class AndroidShellModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AiuoAndroidShell")

    AsyncFunction("checkRoot") {
      val suPath = findSuBinary() ?: "su"
      val res = runProcess(listOf(suPath, "-c", "id"), null, 10_000L)
      val exitCode = (res["exitCode"] as? Int) ?: -1
      val stdout = (res["stdout"] as? String) ?: ""
      val stderr = (res["stderr"] as? String) ?: ""
      val granted = exitCode == 0 && stdout.contains("uid=0")
      val available = granted || findSuBinary() != null
      mapOf(
        "available" to available,
        "granted" to granted,
        "suPath" to (findSuBinary() ?: ""),
        "detail" to (stdout.trim().ifEmpty { stderr.trim() }),
      )
    }

    AsyncFunction("exec") { command: String, options: Map<String, Any?>? ->
      val useRoot = (options?.get("useRoot") as? Boolean) ?: true
      val cwd = options?.get("cwd") as? String
      val rawTimeout = (options?.get("timeoutMs") as? Number)?.toLong() ?: DEFAULT_TIMEOUT_MS
      val timeoutMs = rawTimeout.coerceIn(MIN_TIMEOUT_MS, MAX_TIMEOUT_MS)
      val shell = if (useRoot) (findSuBinary() ?: "su") else "/system/bin/sh"
      val argv = if (cwd.isNullOrBlank()) {
        listOf(shell, "-c", command)
      } else {
        // Set cwd inside the shell too because su often resets working directory.
        val escapedCwd = cwd.replace("'", "'\"'\"'")
        listOf(shell, "-c", "cd '$escapedCwd' && $command")
      }
      runProcess(argv, null, timeoutMs)
    }
  }
}
