import type { ResolvedLocale } from "@/i18n/format";

export type VoiceMode = "native" | "remote" | "unavailable";

export type VoiceAudioRecording = {
  base64: string;
  mimeType: string;
  durationMs: number;
  size: number;
};

export type RemoteVoiceTranscriber = (
  recording: VoiceAudioRecording,
  language?: string,
) => Promise<string>;

const CJK_CHAR = /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;

/** Map app locale to BCP-47 speech recognition locale identifier. */
export function speechLocaleFor(locale: ResolvedLocale): string {
  return locale === "zh-CN" ? "zh-CN" : "en-US";
}

/**
 * Append a newly recognized voice transcript onto existing draft text,
 * inserting a space between Latin words while avoiding extra spaces around CJK text.
 */
export function mergeVoiceTranscript(prefix: string, spoken: string): string {
  const cleanSpoken = spoken.trim();
  if (!cleanSpoken) return prefix;
  if (!prefix.trim()) return cleanSpoken;
  if (/\s$/.test(prefix)) return `${prefix}${cleanSpoken}`;
  const prevChar = prefix.slice(-1);
  const nextChar = cleanSpoken.slice(0, 1);
  if (CJK_CHAR.test(prevChar) || CJK_CHAR.test(nextChar)) {
    return `${prefix}${cleanSpoken}`;
  }
  return `${prefix} ${cleanSpoken}`;
}

/** Format recording duration in mm:ss (e.g. "0:04", "1:12"). */
export function formatVoiceDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** Clamp an incoming audio amplitude sample to [0, 1]. */
export function normalizeAudioLevel(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.max(0, Math.min(1, level));
}

/**
 * Choose the best voice transcription path:
 * 1. If the paired computer has configured remote `speech/transcribe` (e.g. Whisper / SenseVoice)
 *    and device audio recording is available, prefer remote transcription.
 * 2. Otherwise use on-device / OS live speech recognition when available.
 */
export function chooseVoiceMode(options: {
  nativeSpeech: boolean;
  nativeRecording: boolean;
  remoteAvailable: boolean;
}): VoiceMode {
  if (options.remoteAvailable && options.nativeRecording) return "remote";
  if (options.nativeSpeech) return "native";
  return "unavailable";
}
