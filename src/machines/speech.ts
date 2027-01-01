import { newId } from "@/lib/id";
import type { VoiceAudioRecording } from "@/lib/voice";

import { uploadRacpAttachment, type DraftAttachment } from "./attachments";
import type { MachineLink } from "./link";

type SpeechLink = Pick<MachineLink, "call" | "supports">;

/** Whether a paired computer exposes the RACP operations needed for remote speech transcription. */
export function supportsRemoteSpeech(link: SpeechLink): boolean {
  return (
    link.supports("speech/getStatus") &&
    link.supports("speech/transcribe") &&
    link.supports("attachment/create") &&
    link.supports("attachment/append") &&
    link.supports("attachment/complete")
  );
}

/** Query whether the paired computer currently has an active speech-to-text backend configured. */
export async function checkRemoteSpeechAvailable(link: SpeechLink): Promise<boolean> {
  if (!supportsRemoteSpeech(link)) return false;
  try {
    const status = await link.call("speech/getStatus", {});
    return Boolean(status?.transcribe?.available);
  } catch {
    return false;
  }
}

/** Upload recorded audio via RACP chunked attachments and transcribe it via `speech/transcribe`. */
export async function transcribeRemoteAudio(
  link: SpeechLink,
  sessionId: string,
  recording: VoiceAudioRecording,
  language?: string,
): Promise<string> {
  if (!supportsRemoteSpeech(link)) {
    throw new Error("Remote speech transcription is not supported");
  }
  const mimeType = recording.mimeType || "audio/mp4";
  const attachment: DraftAttachment = {
    id: newId(),
    kind: "file",
    name: mimeType.includes("wav") ? "voice-input.wav" : "voice-input.m4a",
    mimeType,
    size: recording.size,
    base64: recording.base64,
  };
  const attachmentId = await uploadRacpAttachment(link, sessionId, attachment);
  if (!attachmentId) {
    throw new Error("Failed to upload voice recording");
  }
  const result = await link.call("speech/transcribe", {
    sessionId,
    attachmentId,
    mimeType,
    ...(language ? { language } : {}),
  });
  return (result?.text ?? "").trim();
}
