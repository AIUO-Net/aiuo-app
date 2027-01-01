package net.aiuo.voice

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Base64
import androidx.core.content.ContextCompat
import expo.modules.interfaces.permissions.PermissionsResponseListener
import expo.modules.interfaces.permissions.PermissionsStatus
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID

private fun normalizeAndroidRms(rmsdB: Float): Double {
  if (!rmsdB.isFinite()) return 0.0
  // Android SpeechRecognizer typically reports RMS in roughly [-2, 10] dB.
  return ((rmsdB.toDouble() + 2.0) / 12.0).coerceIn(0.0, 1.0)
}

private fun normalizeAmplitude(amplitude: Int): Double {
  if (amplitude <= 0) return 0.0
  val ratio = amplitude.toDouble() / 32767.0
  val db = 20.0 * kotlin.math.log10(ratio.coerceAtLeast(0.00001))
  return ((db + 50.0) / 45.0).coerceIn(0.0, 1.0)
}

class VoiceInputModule : Module() {
  private val mainHandler = Handler(Looper.getMainLooper())

  // SpeechRecognizer state (always touched on main thread)
  private var speechRecognizer: SpeechRecognizer? = null
  private var latestTranscript: String = ""
  private var isRecognizing: Boolean = false
  private var isStoppingRecognition: Boolean = false
  private var recognitionGeneration: Int = 0
  private var lastLevelEmitMs: Long = 0
  private var stopRecognitionPromise: Promise? = null
  private var stopTimeoutRunnable: Runnable? = null

  // MediaRecorder state (for remote RACP speech/transcribe)
  private var mediaRecorder: MediaRecorder? = null
  private var recordingFile: File? = null
  private var recordingStartedAtMs: Long = 0
  private var meteringRunnable: Runnable? = null

  private fun requireContext(): Context? = appContext.reactContext

  private fun ensureMicPermission(onResult: (Boolean) -> Unit) {
    val context = requireContext()
    if (context == null) {
      onResult(false)
      return
    }
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
      onResult(true)
      return
    }
    val permissionsManager = appContext.permissions
    if (permissionsManager == null) {
      onResult(false)
      return
    }
    permissionsManager.askForPermissions(
      PermissionsResponseListener { response ->
        val granted = response[Manifest.permission.RECORD_AUDIO]?.status == PermissionsStatus.GRANTED
        onResult(granted)
      },
      Manifest.permission.RECORD_AUDIO,
    )
  }

  private fun finishStopPromiseOnMain(text: String) {
    stopTimeoutRunnable?.let { mainHandler.removeCallbacks(it) }
    stopTimeoutRunnable = null
    val pending = stopRecognitionPromise
    stopRecognitionPromise = null
    pending?.resolve(mapOf("ok" to true, "text" to text))
  }

  private fun teardownRecognitionOnMain() {
    stopTimeoutRunnable?.let { mainHandler.removeCallbacks(it) }
    stopTimeoutRunnable = null
    try {
      speechRecognizer?.cancel()
    } catch (_: Throwable) {
    }
    try {
      speechRecognizer?.destroy()
    } catch (_: Throwable) {
    }
    speechRecognizer = null
    isRecognizing = false
    isStoppingRecognition = false
  }

  private fun teardownRecordingOnMain(deleteFile: Boolean) {
    meteringRunnable?.let { mainHandler.removeCallbacks(it) }
    meteringRunnable = null
    val recorder = mediaRecorder
    mediaRecorder = null
    if (recorder != null) {
      try {
        recorder.stop()
      } catch (_: Throwable) {
      }
      try {
        recorder.release()
      } catch (_: Throwable) {
      }
    }
    if (deleteFile) {
      try {
        recordingFile?.delete()
      } catch (_: Throwable) {
      }
      recordingFile = null
    }
  }

  override fun definition() = ModuleDefinition {
    Name("AiuoVoiceInput")

    Events("onResult", "onLevel", "onEnd", "onError")

    OnDestroy {
      mainHandler.post {
        recognitionGeneration += 1
        finishStopPromiseOnMain(latestTranscript)
        teardownRecognitionOnMain()
        teardownRecordingOnMain(deleteFile = true)
      }
    }

    AsyncFunction("isAvailable") { _: String? ->
      val context = requireContext()
      val speechReady = context != null && SpeechRecognizer.isRecognitionAvailable(context)
      mapOf(
        "speech" to speechReady,
        "recording" to (context != null),
      )
    }

    AsyncFunction("startRecognition") { locale: String?, promise: Promise ->
      ensureMicPermission { granted ->
        if (!granted) {
          promise.resolve(mapOf("ok" to false, "denied" to "microphone"))
          return@ensureMicPermission
        }
        mainHandler.post {
          val context = requireContext()
          if (context == null || !SpeechRecognizer.isRecognitionAvailable(context)) {
            promise.resolve(mapOf("ok" to false, "error" to "unavailable"))
            return@post
          }

          recognitionGeneration += 1
          val generation = recognitionGeneration
          finishStopPromiseOnMain(latestTranscript)
          teardownRecognitionOnMain()
          teardownRecordingOnMain(deleteFile = true)
          latestTranscript = ""
          lastLevelEmitMs = 0

          try {
            val recognizer = SpeechRecognizer.createSpeechRecognizer(context)
            recognizer.setRecognitionListener(object : RecognitionListener {
              override fun onReadyForSpeech(params: Bundle?) = Unit
              override fun onBeginningOfSpeech() = Unit
              override fun onBufferReceived(buffer: ByteArray?) = Unit
              override fun onEndOfSpeech() = Unit
              override fun onEvent(eventType: Int, params: Bundle?) = Unit

              override fun onRmsChanged(rmsdB: Float) {
                if (recognitionGeneration != generation) return
                val now = SystemClock.elapsedRealtime()
                if (now - lastLevelEmitMs < 60) return
                lastLevelEmitMs = now
                sendEvent("onLevel", mapOf("level" to normalizeAndroidRms(rmsdB)))
              }

              override fun onPartialResults(partialResults: Bundle?) {
                if (recognitionGeneration != generation) return
                val text = partialResults
                  ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                  ?.firstOrNull()
                  ?.trim()
                  .orEmpty()
                if (text.isNotEmpty()) {
                  latestTranscript = text
                  sendEvent("onResult", mapOf("text" to text, "isFinal" to false))
                }
              }

              override fun onResults(results: Bundle?) {
                if (recognitionGeneration != generation) return
                val text = results
                  ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                  ?.firstOrNull()
                  ?.trim()
                  .takeUnless { it.isNullOrEmpty() }
                  ?: latestTranscript
                latestTranscript = text
                teardownRecognitionOnMain()
                if (text.isNotEmpty()) {
                  sendEvent("onResult", mapOf("text" to text, "isFinal" to true))
                }
                sendEvent("onEnd", mapOf("text" to text))
                finishStopPromiseOnMain(text)
              }

              override fun onError(error: Int) {
                if (recognitionGeneration != generation) return
                val benign = isStoppingRecognition ||
                  error == SpeechRecognizer.ERROR_NO_MATCH ||
                  error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                val finalText = latestTranscript
                teardownRecognitionOnMain()
                if (benign) {
                  sendEvent("onEnd", mapOf("text" to finalText))
                } else {
                  sendEvent(
                    "onError",
                    mapOf(
                      "code" to "recognition_failed",
                      "message" to "SpeechRecognizer error $error",
                    ),
                  )
                }
                finishStopPromiseOnMain(finalText)
              }
            })

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
              putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
              putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
              putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
              val trimmedLocale = locale?.trim().orEmpty()
              if (trimmedLocale.isNotEmpty()) {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, trimmedLocale)
              }
            }

            speechRecognizer = recognizer
            isRecognizing = true
            isStoppingRecognition = false
            recognizer.startListening(intent)
            promise.resolve(mapOf("ok" to true))
          } catch (err: Throwable) {
            teardownRecognitionOnMain()
            promise.resolve(mapOf("ok" to false, "error" to (err.message ?: "recognition_start_failed")))
          }
        }
      }
    }

    AsyncFunction("stopRecognition") { promise: Promise ->
      mainHandler.post {
        if (!isRecognizing) {
          promise.resolve(mapOf("ok" to true, "text" to latestTranscript))
          return@post
        }
        isStoppingRecognition = true
        stopRecognitionPromise = promise
        val generation = recognitionGeneration
        try {
          speechRecognizer?.stopListening()
        } catch (_: Throwable) {
        }

        val timeout = Runnable {
          if (recognitionGeneration != generation) return@Runnable
          val finalText = latestTranscript
          teardownRecognitionOnMain()
          sendEvent("onEnd", mapOf("text" to finalText))
          finishStopPromiseOnMain(finalText)
        }
        stopTimeoutRunnable?.let { mainHandler.removeCallbacks(it) }
        stopTimeoutRunnable = timeout
        mainHandler.postDelayed(timeout, 1100)
      }
    }

    AsyncFunction("cancelRecognition") { promise: Promise ->
      mainHandler.post {
        recognitionGeneration += 1
        latestTranscript = ""
        finishStopPromiseOnMain("")
        teardownRecognitionOnMain()
        promise.resolve(mapOf("ok" to true))
      }
    }

    AsyncFunction("startRecording") { promise: Promise ->
      ensureMicPermission { granted ->
        if (!granted) {
          promise.resolve(mapOf("ok" to false, "denied" to "microphone"))
          return@ensureMicPermission
        }
        mainHandler.post {
          val context = requireContext()
          if (context == null) {
            promise.resolve(mapOf("ok" to false, "error" to "unavailable"))
            return@post
          }
          recognitionGeneration += 1
          finishStopPromiseOnMain(latestTranscript)
          teardownRecognitionOnMain()
          teardownRecordingOnMain(deleteFile = true)

          val outFile = File(context.cacheDir, "aiuo-voice-${UUID.randomUUID()}.m4a")
          try {
            val recorder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
              MediaRecorder(context)
            } else {
              @Suppress("DEPRECATION")
              MediaRecorder()
            }
            recorder.setAudioSource(MediaRecorder.AudioSource.MIC)
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            recorder.setAudioSamplingRate(16000)
            recorder.setAudioChannels(1)
            recorder.setAudioEncodingBitRate(32000)
            recorder.setOutputFile(outFile.absolutePath)
            recorder.prepare()
            recorder.start()

            mediaRecorder = recorder
            recordingFile = outFile
            recordingStartedAtMs = SystemClock.elapsedRealtime()

            val meter = object : Runnable {
              override fun run() {
                val active = mediaRecorder ?: return
                val amp = try {
                  active.maxAmplitude
                } catch (_: Throwable) {
                  0
                }
                sendEvent("onLevel", mapOf("level" to normalizeAmplitude(amp)))
                mainHandler.postDelayed(this, 65)
              }
            }
            meteringRunnable = meter
            mainHandler.postDelayed(meter, 65)

            promise.resolve(mapOf("ok" to true))
          } catch (err: Throwable) {
            teardownRecordingOnMain(deleteFile = true)
            try {
              outFile.delete()
            } catch (_: Throwable) {
            }
            promise.resolve(mapOf("ok" to false, "error" to (err.message ?: "recorder_start_failed")))
          }
        }
      }
    }

    AsyncFunction("stopRecording") { promise: Promise ->
      mainHandler.post {
        val file = recordingFile
        if (file == null) {
          teardownRecordingOnMain(deleteFile = true)
          promise.resolve(mapOf("ok" to false, "error" to "not_recording"))
          return@post
        }
        val durationMs = (SystemClock.elapsedRealtime() - recordingStartedAtMs).coerceAtLeast(0)
        teardownRecordingOnMain(deleteFile = false)
        recordingFile = null
        try {
          val bytes = file.readBytes()
          if (bytes.isEmpty()) {
            promise.resolve(mapOf("ok" to false, "error" to "empty_recording"))
          } else {
            promise.resolve(
              mapOf(
                "ok" to true,
                "base64" to Base64.encodeToString(bytes, Base64.NO_WRAP),
                "mimeType" to "audio/mp4",
                "durationMs" to durationMs,
                "size" to bytes.size,
              ),
            )
          }
        } catch (err: Throwable) {
          promise.resolve(mapOf("ok" to false, "error" to (err.message ?: "read_failed")))
        } finally {
          try {
            file.delete()
          } catch (_: Throwable) {
          }
        }
      }
    }

    AsyncFunction("cancelRecording") { promise: Promise ->
      mainHandler.post {
        teardownRecordingOnMain(deleteFile = true)
        promise.resolve(mapOf("ok" to true))
      }
    }
  }
}
