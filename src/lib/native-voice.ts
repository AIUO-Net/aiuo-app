import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import { normalizeAudioLevel, type VoiceAudioRecording } from "./voice";

export type VoiceAvailability = {
  speech: boolean;
  recording: boolean;
};

export type VoiceStartResult = {
  ok: boolean;
  denied?: "microphone" | "speech";
  error?: string;
};

export type VoiceStopRecognitionResult = {
  ok: boolean;
  text?: string;
  error?: string;
};

export type VoiceStopRecordingResult =
  | ({ ok: true } & VoiceAudioRecording)
  | { ok: false; error?: string };

export type VoiceEventHandlers = {
  onResult?: (event: { text: string; isFinal: boolean }) => void;
  onLevel?: (event: { level: number }) => void;
  onEnd?: (event: { text: string }) => void;
  onError?: (event: { code: string; message?: string }) => void;
};

type EventSubscription = { remove(): void };

type NativeVoiceModule = {
  isAvailable(locale?: string | null): Promise<VoiceAvailability>;
  startRecognition(locale?: string | null): Promise<VoiceStartResult>;
  stopRecognition(): Promise<VoiceStopRecognitionResult>;
  cancelRecognition(): Promise<{ ok: boolean }>;
  startRecording(): Promise<VoiceStartResult>;
  stopRecording(): Promise<VoiceStopRecordingResult>;
  cancelRecording(): Promise<{ ok: boolean }>;
  addListener?(eventName: string, listener: (payload: Record<string, unknown>) => void): EventSubscription;
};

let cachedNative: NativeVoiceModule | null | undefined;
function getNative(): NativeVoiceModule | null {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return null;
  if (cachedNative === undefined) {
    cachedNative = requireOptionalNativeModule<NativeVoiceModule>("AiuoVoiceInput");
  }
  return cachedNative;
}

export const nativeVoice = {
  get supported(): boolean {
    return (Platform.OS === "ios" || Platform.OS === "android") && getNative() !== null;
  },

  async isAvailable(locale?: string): Promise<VoiceAvailability> {
    const mod = getNative();
    if (!mod) return { speech: false, recording: false };
    try {
      const res = await mod.isAvailable(locale ?? null);
      return { speech: Boolean(res?.speech), recording: Boolean(res?.recording) };
    } catch {
      return { speech: false, recording: false };
    }
  },

  async startRecognition(locale?: string): Promise<VoiceStartResult> {
    const mod = getNative();
    if (!mod) return { ok: false, error: "unavailable" };
    return mod.startRecognition(locale ?? null);
  },

  async stopRecognition(): Promise<VoiceStopRecognitionResult> {
    const mod = getNative();
    if (!mod) return { ok: false, error: "unavailable" };
    return mod.stopRecognition();
  },

  async cancelRecognition(): Promise<void> {
    const mod = getNative();
    if (!mod) return;
    await mod.cancelRecognition().catch(() => undefined);
  },

  async startRecording(): Promise<VoiceStartResult> {
    const mod = getNative();
    if (!mod) return { ok: false, error: "unavailable" };
    return mod.startRecording();
  },

  async stopRecording(): Promise<VoiceStopRecordingResult> {
    const mod = getNative();
    if (!mod) return { ok: false, error: "unavailable" };
    return mod.stopRecording();
  },

  async cancelRecording(): Promise<void> {
    const mod = getNative();
    if (!mod) return;
    await mod.cancelRecording().catch(() => undefined);
  },

  subscribe(handlers: VoiceEventHandlers): () => void {
    const mod = getNative();
    if (!mod?.addListener) return () => undefined;
    const subs: EventSubscription[] = [];
    if (handlers.onResult) {
      const cb = handlers.onResult;
      subs.push(mod.addListener("onResult", (payload) => {
        cb({
          text: typeof payload.text === "string" ? payload.text : "",
          isFinal: Boolean(payload.isFinal),
        });
      }));
    }
    if (handlers.onLevel) {
      const cb = handlers.onLevel;
      subs.push(mod.addListener("onLevel", (payload) => {
        const raw = typeof payload.level === "number" ? payload.level : 0;
        cb({ level: normalizeAudioLevel(raw) });
      }));
    }
    if (handlers.onEnd) {
      const cb = handlers.onEnd;
      subs.push(mod.addListener("onEnd", (payload) => {
        cb({ text: typeof payload.text === "string" ? payload.text : "" });
      }));
    }
    if (handlers.onError) {
      const cb = handlers.onError;
      subs.push(mod.addListener("onError", (payload) => {
        cb({
          code: typeof payload.code === "string" ? payload.code : "recognition_failed",
          ...(typeof payload.message === "string" ? { message: payload.message } : {}),
        });
      }));
    }
    return () => {
      for (const sub of subs) {
        try {
          sub.remove();
        } catch {
          // ignore cleanup failure
        }
      }
    };
  },
};
