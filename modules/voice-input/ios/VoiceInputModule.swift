import AVFoundation
import ExpoModulesCore
import Speech

private func normalizedRmsLevel(buffer: AVAudioPCMBuffer) -> Double {
  guard let channelData = buffer.floatChannelData?[0] else { return 0 }
  let frameLength = Int(buffer.frameLength)
  guard frameLength > 0 else { return 0 }
  var sum: Float = 0
  for i in 0..<frameLength {
    let sample = channelData[i]
    sum += sample * sample
  }
  let rms = sqrt(sum / Float(frameLength))
  if rms <= 0.00001 { return 0 }
  let db = 20.0 * log10(Double(rms))
  return max(0.0, min(1.0, (db + 50.0) / 45.0))
}

private func normalizedDecibelLevel(_ db: Float) -> Double {
  if !db.isFinite || db <= -55.0 { return 0.0 }
  return max(0.0, min(1.0, (Double(db) + 50.0) / 45.0))
}

public class VoiceInputModule: Module {
  private let queue = DispatchQueue(label: "net.aiuo.voice.input")

  // Speech recognition state
  private var audioEngine: AVAudioEngine?
  private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
  private var recognitionTask: SFSpeechRecognitionTask?
  private var latestTranscript: String = ""
  private var isRecognizing: Bool = false
  private var isStoppingRecognition: Bool = false
  private var recognitionGeneration: Int = 0
  private var lastLevelEmitAt: TimeInterval = 0
  private var stopRecognitionPromise: Promise?
  private var stopTimeoutWork: DispatchWorkItem?

  // Audio recording state (for remote RACP speech/transcribe)
  private var audioRecorder: AVAudioRecorder?
  private var recordingURL: URL?
  private var recordingStartedAt: TimeInterval = 0
  private var meteringTimer: DispatchSourceTimer?

  private func resolveSpeechRecognizer(localeIdentifier: String?) -> SFSpeechRecognizer? {
    if let raw = localeIdentifier?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty {
      let locale = Locale(identifier: raw)
      if let rec = SFSpeechRecognizer(locale: locale), rec.isAvailable {
        return rec
      }
    }
    if let current = SFSpeechRecognizer(locale: Locale.current), current.isAvailable {
      return current
    }
    if let fallback = SFSpeechRecognizer(), fallback.isAvailable {
      return fallback
    }
    return nil
  }

  private func requestMicrophonePermission(_ completion: @escaping (Bool) -> Void) {
    let session = AVAudioSession.sharedInstance()
    switch session.recordPermission {
    case .granted:
      completion(true)
    case .denied:
      completion(false)
    case .undetermined:
      session.requestRecordPermission { granted in
        completion(granted)
      }
    @unknown default:
      completion(false)
    }
  }

  private func requestSpeechPermission(_ completion: @escaping (Bool) -> Void) {
    let status = SFSpeechRecognizer.authorizationStatus()
    switch status {
    case .authorized:
      completion(true)
    case .denied, .restricted:
      completion(false)
    case .notDetermined:
      SFSpeechRecognizer.requestAuthorization { next in
        completion(next == .authorized)
      }
    @unknown default:
      completion(false)
    }
  }

  private func deactivateAudioSession() {
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  private func teardownRecognitionLocked(deactivate: Bool = true) {
    stopTimeoutWork?.cancel()
    stopTimeoutWork = nil

    if let engine = audioEngine {
      if engine.isRunning {
        engine.stop()
      }
      engine.inputNode.removeTap(onBus: 0)
    }
    audioEngine = nil

    recognitionRequest?.endAudio()
    recognitionRequest = nil

    recognitionTask?.cancel()
    recognitionTask = nil

    isRecognizing = false
    isStoppingRecognition = false

    if deactivate {
      deactivateAudioSession()
    }
  }

  private func finishStopPromiseLocked(text: String) {
    stopTimeoutWork?.cancel()
    stopTimeoutWork = nil
    if let promise = stopRecognitionPromise {
      stopRecognitionPromise = nil
      promise.resolve(["ok": true, "text": text])
    }
  }

  private func teardownRecordingLocked(deleteFile: Bool, deactivate: Bool = true) {
    meteringTimer?.cancel()
    meteringTimer = nil
    if let recorder = audioRecorder {
      if recorder.isRecording {
        recorder.stop()
      }
    }
    audioRecorder = nil
    if deleteFile, let url = recordingURL {
      try? FileManager.default.removeItem(at: url)
    }
    if deleteFile {
      recordingURL = nil
    }
    if deactivate {
      deactivateAudioSession()
    }
  }

  public func definition() -> ModuleDefinition {
    Name("AiuoVoiceInput")

    Events("onResult", "onLevel", "onEnd", "onError")

    OnDestroy {
      self.queue.sync {
        self.recognitionGeneration += 1
        self.finishStopPromiseLocked(text: self.latestTranscript)
        self.teardownRecognitionLocked(deactivate: false)
        self.teardownRecordingLocked(deleteFile: true, deactivate: true)
      }
    }

    AsyncFunction("isAvailable") { (locale: String?) -> [String: Any] in
      let speechReady = self.resolveSpeechRecognizer(localeIdentifier: locale) != nil
      return [
        "speech": speechReady,
        "recording": true,
      ]
    }

    AsyncFunction("startRecognition") { (locale: String?, promise: Promise) in
      self.requestMicrophonePermission { micGranted in
        guard micGranted else {
          promise.resolve(["ok": false, "denied": "microphone"])
          return
        }
        self.requestSpeechPermission { speechGranted in
          guard speechGranted else {
            promise.resolve(["ok": false, "denied": "speech"])
            return
          }
          self.queue.async {
            self.recognitionGeneration += 1
            let generation = self.recognitionGeneration
            self.finishStopPromiseLocked(text: self.latestTranscript)
            self.teardownRecognitionLocked(deactivate: false)
            self.teardownRecordingLocked(deleteFile: true, deactivate: false)
            self.latestTranscript = ""
            self.lastLevelEmitAt = 0

            guard let recognizer = self.resolveSpeechRecognizer(localeIdentifier: locale) else {
              promise.resolve(["ok": false, "error": "unavailable"])
              return
            }

            do {
              let session = AVAudioSession.sharedInstance()
              try session.setCategory(
                .playAndRecord,
                mode: .measurement,
                options: [.duckOthers, .defaultToSpeaker, .allowBluetooth]
              )
              try session.setActive(true, options: .notifyOthersOnDeactivation)

              let request = SFSpeechAudioBufferRecognitionRequest()
              request.shouldReportPartialResults = true
              request.addsPunctuation = true
              request.taskHint = .dictation

              let engine = AVAudioEngine()
              let inputNode = engine.inputNode
              let recordingFormat = inputNode.outputFormat(forBus: 0)
              guard recordingFormat.sampleRate > 0 && recordingFormat.channelCount > 0 else {
                self.deactivateAudioSession()
                promise.resolve(["ok": false, "error": "audio_input_unavailable"])
                return
              }

              inputNode.removeTap(onBus: 0)
              inputNode.installTap(onBus: 0, bufferSize: 1024, format: recordingFormat) { [weak self] buffer, _ in
                request.append(buffer)
                guard let self else { return }
                let now = CACurrentMediaTime()
                if now - self.lastLevelEmitAt >= 0.06 {
                  self.lastLevelEmitAt = now
                  let level = normalizedRmsLevel(buffer: buffer)
                  self.sendEvent("onLevel", ["level": level])
                }
              }

              engine.prepare()
              try engine.start()

              self.audioEngine = engine
              self.recognitionRequest = request
              self.isRecognizing = true
              self.isStoppingRecognition = false

              self.recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
                guard let self else { return }
                self.queue.async {
                  guard self.recognitionGeneration == generation else { return }

                  if let result {
                    let transcript = result.bestTranscription.formattedString
                    self.latestTranscript = transcript
                    self.sendEvent("onResult", [
                      "text": transcript,
                      "isFinal": result.isFinal,
                    ])
                    if result.isFinal {
                      self.teardownRecognitionLocked(deactivate: true)
                      self.sendEvent("onEnd", ["text": transcript])
                      self.finishStopPromiseLocked(text: transcript)
                      return
                    }
                  }

                  if let error {
                    let nsError = error as NSError
                    let isBenignStop =
                      self.isStoppingRecognition ||
                      nsError.code == 216 ||
                      nsError.code == 203 ||
                      nsError.code == 301 ||
                      nsError.code == 1110
                    let finalText = self.latestTranscript
                    self.teardownRecognitionLocked(deactivate: true)
                    if isBenignStop {
                      self.sendEvent("onEnd", ["text": finalText])
                    } else {
                      self.sendEvent("onError", [
                        "code": "recognition_failed",
                        "message": error.localizedDescription,
                      ])
                    }
                    self.finishStopPromiseLocked(text: finalText)
                  }
                }
              }

              promise.resolve(["ok": true])
            } catch {
              self.teardownRecognitionLocked(deactivate: true)
              promise.resolve(["ok": false, "error": error.localizedDescription])
            }
          }
        }
      }
    }

    AsyncFunction("stopRecognition") { (promise: Promise) in
      self.queue.async {
        guard self.isRecognizing else {
          promise.resolve(["ok": true, "text": self.latestTranscript])
          return
        }
        self.isStoppingRecognition = true
        self.stopRecognitionPromise = promise
        let generation = self.recognitionGeneration

        if let engine = self.audioEngine {
          if engine.isRunning {
            engine.stop()
          }
          engine.inputNode.removeTap(onBus: 0)
        }
        self.audioEngine = nil
        self.recognitionRequest?.endAudio()

        let timeout = DispatchWorkItem { [weak self] in
          guard let self, self.recognitionGeneration == generation else { return }
          let finalText = self.latestTranscript
          self.teardownRecognitionLocked(deactivate: true)
          self.sendEvent("onEnd", ["text": finalText])
          self.finishStopPromiseLocked(text: finalText)
        }
        self.stopTimeoutWork?.cancel()
        self.stopTimeoutWork = timeout
        self.queue.asyncAfter(deadline: .now() + 1.1, execute: timeout)
      }
    }

    AsyncFunction("cancelRecognition") { () -> [String: Any] in
      self.queue.sync {
        self.recognitionGeneration += 1
        self.latestTranscript = ""
        self.finishStopPromiseLocked(text: "")
        self.teardownRecognitionLocked(deactivate: true)
      }
      return ["ok": true]
    }

    AsyncFunction("startRecording") { (promise: Promise) in
      self.requestMicrophonePermission { micGranted in
        guard micGranted else {
          promise.resolve(["ok": false, "denied": "microphone"])
          return
        }
        self.queue.async {
          self.recognitionGeneration += 1
          self.finishStopPromiseLocked(text: self.latestTranscript)
          self.teardownRecognitionLocked(deactivate: false)
          self.teardownRecordingLocked(deleteFile: true, deactivate: false)

          do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(
              .playAndRecord,
              mode: .default,
              options: [.duckOthers, .defaultToSpeaker, .allowBluetooth]
            )
            try session.setActive(true, options: .notifyOthersOnDeactivation)

            let fileURL = FileManager.default.temporaryDirectory
              .appendingPathComponent("aiuo-voice-\(UUID().uuidString).m4a")
            let settings: [String: Any] = [
              AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
              AVSampleRateKey: 16_000,
              AVNumberOfChannelsKey: 1,
              AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue,
              AVEncoderBitRateKey: 32_000,
            ]

            let recorder = try AVAudioRecorder(url: fileURL, settings: settings)
            recorder.isMeteringEnabled = true
            guard recorder.prepareToRecord(), recorder.record() else {
              self.deactivateAudioSession()
              promise.resolve(["ok": false, "error": "recorder_start_failed"])
              return
            }

            self.audioRecorder = recorder
            self.recordingURL = fileURL
            self.recordingStartedAt = CACurrentMediaTime()

            let timer = DispatchSource.makeTimerSource(queue: self.queue)
            timer.schedule(deadline: .now() + 0.06, repeating: 0.065)
            timer.setEventHandler { [weak self] in
              guard let self, let rec = self.audioRecorder, rec.isRecording else { return }
              rec.updateMeters()
              let level = normalizedDecibelLevel(rec.averagePower(forChannel: 0))
              self.sendEvent("onLevel", ["level": level])
            }
            timer.resume()
            self.meteringTimer = timer

            promise.resolve(["ok": true])
          } catch {
            self.teardownRecordingLocked(deleteFile: true, deactivate: true)
            promise.resolve(["ok": false, "error": error.localizedDescription])
          }
        }
      }
    }

    AsyncFunction("stopRecording") { () -> [String: Any] in
      return self.queue.sync {
        guard let url = self.recordingURL else {
          self.teardownRecordingLocked(deleteFile: true, deactivate: true)
          return ["ok": false, "error": "not_recording"]
        }
        let durationMs = max(0, Int((CACurrentMediaTime() - self.recordingStartedAt) * 1000.0))
        self.teardownRecordingLocked(deleteFile: false, deactivate: true)
        self.recordingURL = nil
        defer { try? FileManager.default.removeItem(at: url) }

        do {
          let data = try Data(contentsOf: url)
          guard !data.isEmpty else {
            return ["ok": false, "error": "empty_recording"]
          }
          return [
            "ok": true,
            "base64": data.base64EncodedString(),
            "mimeType": "audio/mp4",
            "durationMs": durationMs,
            "size": data.count,
          ]
        } catch {
          return ["ok": false, "error": error.localizedDescription]
        }
      }
    }

    AsyncFunction("cancelRecording") { () -> [String: Any] in
      self.queue.sync {
        self.teardownRecordingLocked(deleteFile: true, deactivate: true)
      }
      return ["ok": true]
    }
  }
}
