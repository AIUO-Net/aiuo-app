import { describe, expect, it, vi } from "vitest";

import {
  chooseVoiceMode,
  formatVoiceDuration,
  mergeVoiceTranscript,
  normalizeAudioLevel,
  speechLocaleFor,
} from "@/lib/voice";
import { bytesToBase64 } from "@/machines/attachments";
import { checkRemoteSpeechAvailable, supportsRemoteSpeech, transcribeRemoteAudio } from "@/machines/speech";

describe("voice input helpers", () => {
  it("maps app locales to BCP-47 speech locales", () => {
    expect(speechLocaleFor("zh-CN")).toBe("zh-CN");
    expect(speechLocaleFor("en")).toBe("en-US");
  });

  it("merges spoken transcripts cleanly across CJK and Latin boundaries", () => {
    expect(mergeVoiceTranscript("", "hello world")).toBe("hello world");
    expect(mergeVoiceTranscript("   ", "你好世界")).toBe("你好世界");
    expect(mergeVoiceTranscript("Fix the bug", "")).toBe("Fix the bug");
    expect(mergeVoiceTranscript("Fix the bug", "in Composer")).toBe("Fix the bug in Composer");
    expect(mergeVoiceTranscript("Fix the bug ", "in Composer")).toBe("Fix the bug in Composer");
    expect(mergeVoiceTranscript("帮我修复一下", "语音输入")).toBe("帮我修复一下语音输入");
    expect(mergeVoiceTranscript("帮我修复", "Composer")).toBe("帮我修复Composer");
    expect(mergeVoiceTranscript("Refactor", "语音模块")).toBe("Refactor语音模块");
  });

  it("formats durations as mm:ss and clamps audio levels to [0, 1]", () => {
    expect(formatVoiceDuration(-500)).toBe("0:00");
    expect(formatVoiceDuration(0)).toBe("0:00");
    expect(formatVoiceDuration(4_900)).toBe("0:04");
    expect(formatVoiceDuration(65_000)).toBe("1:05");

    expect(normalizeAudioLevel(Number.NaN)).toBe(0);
    expect(normalizeAudioLevel(-0.2)).toBe(0);
    expect(normalizeAudioLevel(0.42)).toBe(0.42);
    expect(normalizeAudioLevel(2.5)).toBe(1);
  });

  it("chooses remote transcription when available and falls back to native speech", () => {
    expect(chooseVoiceMode({ nativeSpeech: true, nativeRecording: true, remoteAvailable: true })).toBe("remote");
    expect(chooseVoiceMode({ nativeSpeech: false, nativeRecording: true, remoteAvailable: true })).toBe("remote");
    expect(chooseVoiceMode({ nativeSpeech: true, nativeRecording: true, remoteAvailable: false })).toBe("native");
    expect(chooseVoiceMode({ nativeSpeech: true, nativeRecording: false, remoteAvailable: true })).toBe("native");
    expect(chooseVoiceMode({ nativeSpeech: false, nativeRecording: true, remoteAvailable: false })).toBe("unavailable");
  });
});

describe("RACP remote speech transcription", () => {
  const allSpeechOps = new Set([
    "speech/getStatus",
    "speech/transcribe",
    "attachment/create",
    "attachment/append",
    "attachment/complete",
  ]);

  it("checks capability support and transcribe availability safely", async () => {
    const partialLink = {
      supports: (op: string) => op === "speech/getStatus",
      call: vi.fn(),
    } as never;
    expect(supportsRemoteSpeech(partialLink)).toBe(false);
    expect(await checkRemoteSpeechAvailable(partialLink)).toBe(false);

    const readyLink = {
      supports: (op: string) => allSpeechOps.has(op),
      call: vi.fn(async () => ({
        transcribe: { configured: true, available: true, modelId: "whisper-1" },
        synthesize: { configured: false, available: false },
        protocols: [],
      })),
    } as never;
    expect(supportsRemoteSpeech(readyLink)).toBe(true);
    expect(await checkRemoteSpeechAvailable(readyLink)).toBe(true);

    const failingLink = {
      supports: (op: string) => allSpeechOps.has(op),
      call: vi.fn(async () => { throw new Error("network"); }),
    } as never;
    expect(await checkRemoteSpeechAvailable(failingLink)).toBe(false);
  });

  it("uploads recorded audio via chunked attachments and invokes speech/transcribe", async () => {
    const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const link = {
      supports: (op: string) => allSpeechOps.has(op),
      call: vi.fn(async (method: string, params: Record<string, unknown>) => {
        calls.push({ method, params });
        if (method === "attachment/create") return { attachment: { id: "att-voice-1" } };
        if (method === "attachment/append") return { ok: true };
        if (method === "attachment/complete") return { attachment: { id: "att-voice-1" } };
        if (method === "speech/transcribe") return { text: "  Deploy to staging  " };
        throw new Error(`Unexpected RPC: ${method}`);
      }),
    } as never;

    const audioBytes = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]);
    const text = await transcribeRemoteAudio(
      link,
      "sess-42",
      {
        base64: bytesToBase64(audioBytes),
        mimeType: "audio/mp4",
        durationMs: 2400,
        size: audioBytes.length,
      },
      "en-US",
    );

    expect(text).toBe("Deploy to staging");
    expect(calls.map((c) => c.method)).toEqual([
      "attachment/create",
      "attachment/append",
      "attachment/complete",
      "speech/transcribe",
    ]);
    expect(calls[0]!.params).toMatchObject({
      sessionId: "sess-42",
      name: "voice-input.m4a",
      mimeType: "audio/mp4",
      sizeBytes: audioBytes.length,
    });
    expect(calls[3]!.params).toEqual({
      sessionId: "sess-42",
      attachmentId: "att-voice-1",
      mimeType: "audio/mp4",
      language: "en-US",
    });
  });
});
