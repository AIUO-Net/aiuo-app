import { feel } from "./feel";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Image, Keyboard, LayoutAnimation, Linking, Platform, Pressable, ScrollView, Text, TextInput, View, type TextInputInstance } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { FadeIn, FadeOut, LinearTransition, ZoomIn, ZoomOut, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from "react-native-reanimated";

import { currentLocale, joinLabel, t } from "@/i18n";
import { nativeVoice } from "@/lib/native-voice";
import {
  chooseVoiceMode,
  formatVoiceDuration,
  mergeVoiceTranscript,
  speechLocaleFor,
  type RemoteVoiceTranscriber,
  type VoiceMode,
} from "@/lib/voice";
import type { DraftAttachment } from "@/machines/attachments";
import { mono, radius, space, type, useTheme } from "@/theme";

import { AiuoLoader } from "./AiuoLoader";
import { HAIR, useFieldLook } from "./controls";
import { Fade, GLASS, GlassPanel } from "./Glass";
import { Icon, type IconName } from "./Icon";
import { CRISP_EASE, DURATION, PRESS_SPRING, usePressScale } from "./motion";
import { GUTTER, column, useBarInset, useLow, useRest } from "./Screen";
import { toast } from "./toast";
import { VoiceWaveform } from "./VoiceWaveform";

/** The height of one line at the bottom, whatever it holds: a composer at rest, a search field, the way to a new conversation. */
export const LINE = 52;

const EXPAND_ANIM = {
  duration: 210,
  create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
  update: { type: LayoutAnimation.Types.easeInEaseOut },
  delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
};

export type ComposerSuggestion = {
  id: string;
  label: string;
  description?: string;
  insertText: string;
  icon: IconName;
};

/**
 * Holds what floats at the bottom of a `Body`. It clears the home indicator and
 * drops that room above a keyboard. What does not fit below the bar has to
 * shrink. `onSize` tells the list behind it how much it covers.
 */
export function Foot({ children, onSize }: { children: ReactNode; onSize?(height: number): void }) {
  const top = useBarInset();
  const rest = useRest();
  const { progress } = useReanimatedKeyboardAnimation();
  const [size, setSize] = useState(LINE);
  const style = useAnimatedStyle(() => ({ paddingBottom: interpolate(progress.value, [0, 1], [rest, space.s]) }));
  const reach = size + rest + space.xl;
  return (
    <Animated.View pointerEvents="box-none" style={[{ position: "absolute", left: 0, right: 0, top, bottom: 0, justifyContent: "flex-end" }, style]}>
      {/* Translucent frost mist behind the floating dock so scrolled content glides softly beneath it. */}
      <Fade edge="bottom" size={reach} solid={GLASS ? 0.1 : Math.min(0.42, (rest + size * 0.45) / reach)} peak={GLASS ? 0.8 : 0.88} />
      <View pointerEvents="box-none" style={[column, { flexShrink: 1, paddingHorizontal: GUTTER }]} onLayout={({ nativeEvent: { layout } }) => { setSize(layout.height); onSize?.(layout.height + rest); }}>{children}</View>
    </Animated.View>
  );
}

const shrink = { flexShrink: 1 } as const;
/** One piece of glass for the composer and all that belongs to the next message. */
export function Dock({ children, dense, onSize }: { children: ReactNode; dense?: boolean; onSize?(height: number): void }) {
  return <Foot {...(onSize ? { onSize } : {})}><GlassPanel radius={radius.panel} dense={dense} style={shrink} contentStyle={shrink}>{children}</GlassPanel></Foot>;
}

/** Model & reasoning selector pill shown inside the expanded composer toolbar. */
export function Choice({ mark, label, badge, name, onPress, disabled, readOnly, short }: { mark: ReactNode | null; label: string; badge?: string; name: string; onPress?(): void; disabled?: boolean; readOnly?: boolean; short?: boolean }) {
  const { c } = useTheme();
  const inactive = Boolean(disabled || readOnly || !onPress);
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.96, inactive);
  return (
    <Animated.View style={[{ flexShrink: 1 }, animatedStyle]}>
      <Pressable accessibilityRole={readOnly ? "text" : "button"} accessibilityLabel={joinLabel(name, label, badge)} accessibilityState={{ disabled: inactive }} disabled={inactive} onPress={onPress} onPressIn={onPressIn} onPressOut={onPressOut} hitSlop={{ top: 6, bottom: 6 }}
        style={({ pressed }) => ({
          flexDirection: "row", alignItems: "center", gap: 6, height: 34, paddingLeft: 10, paddingRight: readOnly ? 10 : 8,
          borderRadius: 17, flexShrink: 1, backgroundColor: c.fill, opacity: disabled && !readOnly ? 0.45 : pressed && !inactive ? 0.78 : 1,
        })}>
        {mark}
        {short && mark ? null : <Text numberOfLines={1} ellipsizeMode="middle" maxFontSizeMultiplier={1.35} style={[type.note, { color: c.ink, fontWeight: "500", flexShrink: 1 }]}>{label}</Text>}
        {badge ? (
          <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[type.caption, { color: c.ink2 }]}>{`· ${badge}`}</Text>
        ) : null}
        {readOnly ? null : <Icon name="down" size={13} color={c.ink3} />}
      </Pressable>
    </Animated.View>
  );
}

/**
 * A round key. When a solid key becomes usable it does not just change colour:
 * the ink fills it from the centre while it settles from a slightly smaller
 * size, so the eye catches the moment a message can go.
 */
function RoundButton({ icon, label, onPress, disabled, quiet }: { icon: IconName | "stop"; label: string; onPress(): void; disabled?: boolean; quiet?: boolean }) {
  const { c } = useTheme();
  const still = useReducedMotion();
  const solid = !quiet && !disabled;
  const lit = useSharedValue(solid ? 1 : 0);
  useEffect(() => {
    lit.value = still ? (solid ? 1 : 0) : withSpring(solid ? 1 : 0, PRESS_SPRING);
  }, [lit, solid, still]);
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.88, Boolean(disabled));
  const body = useAnimatedStyle(() => ({ transform: [{ scale: interpolate(lit.value, [0, 1], [0.94, 1]) }] }));
  const fillStyle = useAnimatedStyle(() => ({ opacity: lit.value, transform: [{ scale: interpolate(lit.value, [0, 1], [0.4, 1]) }] }));
  const ink = solid ? c.onInk : disabled ? c.ink3 : c.ink;
  return (
    <Animated.View style={[animatedStyle, body]}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} onPress={onPress} onPressIn={onPressIn} onPressOut={onPressOut} hitSlop={6}
        style={({ pressed }) => ({ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: c.fill, overflow: "hidden", opacity: pressed ? 0.82 : 1 })}>
        <Animated.View pointerEvents="none" style={[{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 17, backgroundColor: c.ink }, fillStyle]} />
        <Animated.View key={`${icon}-${solid ? "solid" : "soft"}`} entering={still ? undefined : FadeIn.duration(DURATION.quick)}>
          {icon === "stop" ? <View style={{ width: 11, height: 11, borderRadius: 3, backgroundColor: ink }} /> : <Icon name={icon} size={19} color={ink} weight={2.3} />}
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

/** One way to add something to the next message. */
function AttachOption({ icon, label, onPress }: { icon: IconName; label: string; onPress(): void }) {
  const { c } = useTheme();
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.95);
  return (
    <Animated.View style={animatedStyle}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} onPressIn={onPressIn} onPressOut={onPressOut}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: space.m, height: 32, borderRadius: 16, backgroundColor: pressed ? c.pressed : c.fill })}>
        <Icon name={icon} size={14} color={c.ink} />
        <Text style={[type.label, { color: c.ink }]}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

function detectTrigger(text: string): { trigger: "/" | "@"; query: string; start: number } | null {
  const slash = /(?:^|\s)(\/([^\s]*))$/.exec(text);
  if (slash) {
    const token = slash[1]!;
    return { trigger: "/", query: slash[2] ?? "", start: text.length - token.length };
  }
  const mention = /(?:^|\s)(@([^\s]*))$/.exec(text);
  if (mention) {
    const token = mention[1]!;
    return { trigger: "@", query: mention[2] ?? "", start: text.length - token.length };
  }
  return null;
}

/** Unsent text outlives its screen, not the app. */
const drafts = new Map<string, string>();
const draftAttachments = new Map<string, DraftAttachment[]>();

export type ComposerHandle = { setText(text: string, attachments?: readonly DraftAttachment[]): void; focus(): void };

/**
 * ChatGPT-style floating composer with desktop-parity capabilities:
 * - At rest (unfocused, empty): a single clean pill with placeholder + send/stop button.
 * - On focus / draft / attachments / active picker: smoothly unfolds toolbar row with attachments, model & controls.
 * - Supports `/` command & `@` mention autocomplete, image/file attachments, and running-state steer.
 */
export function Composer({
  ref,
  id,
  placeholder,
  onSend,
  onSteer,
  onStop,
  onAttach,
  onTranscribe,
  voice = true,
  suggestions,
  onOpenChange,
  disabled,
  autoFocus,
  expanded,
  children,
}: {
  ref?: Ref<ComposerHandle>;
  id: string;
  placeholder: string;
  /** Resolve with `false` to give the text back. */
  onSend(text: string, attachments?: readonly DraftAttachment[]): unknown;
  /** Mid-turn steering while a turn is running. */
  onSteer?: ((text: string, attachments?: readonly DraftAttachment[]) => unknown) | undefined;
  onStop?: (() => void) | undefined;
  /** Pick an image or file attachment from the device. */
  onAttach?: ((kind: "image" | "file") => Promise<DraftAttachment | null>) | undefined;
  /** Optional remote RACP speech-to-text transcriber (`speech/transcribe`). */
  onTranscribe?: RemoteVoiceTranscriber | undefined;
  /** Enable microphone voice input when native audio/speech is supported. Defaults to true. */
  voice?: boolean;
  /** Provide `/` command or `@` file/subagent suggestions. */
  suggestions?: ((trigger: "/" | "@", query: string) => Promise<ComposerSuggestion[]> | ComposerSuggestion[]) | undefined;
  onOpenChange?(open: boolean): void;
  disabled?: boolean;
  autoFocus?: boolean;
  expanded?: boolean;
  children?(short: boolean): ReactNode;
}) {
  const { c } = useTheme();
  const look = useFieldLook();
  const [text, setText] = useState(drafts.get(id) ?? "");
  const [attachments, setAttachments] = useState<DraftAttachment[]>(() => draftAttachments.get(id) ?? []);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [matches, setMatches] = useState<ComposerSuggestion[]>([]);
  const [focused, setFocused] = useState(Boolean(autoFocus));
  const [voicePhase, setVoicePhase] = useState<"idle" | "listening" | "transcribing">("idle");
  const [voiceMode, setVoiceMode] = useState<Exclude<VoiceMode, "unavailable"> | null>(null);
  const [voiceSpoken, setVoiceSpoken] = useState("");
  const [voiceElapsedMs, setVoiceElapsedMs] = useState(0);
  const voiceLevel = useSharedValue(0);
  const voiceRunRef = useRef(0);
  const voicePrefixRef = useRef("");
  const voiceSpokenRef = useRef("");
  const voiceModeRef = useRef<Exclude<VoiceMode, "unavailable"> | null>(null);
  const voiceUnsubRef = useRef<(() => void) | null>(null);
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const voiceStartedAtRef = useRef(0);
  const input = useRef<TextInputInstance>(null);
  const voiceEnabled = voice && nativeVoice.supported;
  const voiceActive = voicePhase !== "idle";
  // Android puts the keyboard away and leaves the caret. Without a keyboard nobody is writing.
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const hidden = Keyboard.addListener("keyboardDidHide", () => input.current?.blur());
    return () => hidden.remove();
  }, []);
  const low = useLow();
  const open = focused || text !== "" || attachments.length > 0 || attachMenuOpen || Boolean(expanded) || voiceActive;
  const change = useCallback((next: string) => {
    setText(next);
    if (next) drafts.set(id, next);
    else drafts.delete(id);
  }, [id]);
  const changeAttachments = useCallback((next: DraftAttachment[]) => {
    setAttachments(next);
    if (next.length) draftAttachments.set(id, next);
    else draftAttachments.delete(id);
  }, [id]);
  useEffect(() => { onOpenChange?.(open); }, [onOpenChange, open]);
  useImperativeHandle(ref, () => ({
    setText(next: string, nextAttachments?: readonly DraftAttachment[]) {
      LayoutAnimation.configureNext(EXPAND_ANIM);
      change(next);
      if (nextAttachments) changeAttachments([...nextAttachments]);
      input.current?.focus();
    },
    focus() {
      input.current?.focus();
    },
  }), [change, changeAttachments]);

  const clearVoiceResources = useCallback(() => {
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    voiceUnsubRef.current?.();
    voiceUnsubRef.current = null;
    voiceLevel.value = 0;
  }, [voiceLevel]);

  const resetVoiceUi = useCallback(() => {
    clearVoiceResources();
    voiceModeRef.current = null;
    voiceSpokenRef.current = "";
    setVoicePhase("idle");
    setVoiceMode(null);
    setVoiceSpoken("");
    setVoiceElapsedMs(0);
  }, [clearVoiceResources]);

  // Tear down any active microphone session on unmount.
  useEffect(() => () => {
    voiceRunRef.current += 1;
    const activeMode = voiceModeRef.current;
    clearVoiceResources();
    if (activeMode === "native") void nativeVoice.cancelRecognition();
    else if (activeMode === "remote") void nativeVoice.cancelRecording();
  }, [clearVoiceResources]);

  const showPermissionToast = useCallback((denied: "microphone" | "speech") => {
    toast(t(denied === "speech" ? "voiceSpeechDenied" : "voiceMicDenied"), {
      duration: 4000,
      action: {
        label: t("openSystemSettings"),
        onPress: () => void Linking.openSettings(),
      },
    });
  }, []);

  const submitMessage = async (mode: "send" | "steer", rawMessage: string, currentAttachments: DraftAttachment[]) => {
    const message = rawMessage.trim();
    if ((!message && !currentAttachments.length) || disabled) return;
    feel.tap();
    setAttachMenuOpen(false);
    setMatches([]);
    if (!hasExtra && !focused && !expanded) LayoutAnimation.configureNext(EXPAND_ANIM);
    change("");
    changeAttachments([]);
    const runner = mode === "steer" && onSteer ? onSteer : onSend;
    if (await runner(message, currentAttachments.length ? currentAttachments : undefined) === false) {
      change(message);
      changeAttachments(currentAttachments);
    }
  };

  const startVoice = async () => {
    if (!voiceEnabled || disabled || voiceActive) return;
    const runId = voiceRunRef.current + 1;
    voiceRunRef.current = runId;
    const locale = speechLocaleFor(currentLocale());
    const avail = await nativeVoice.isAvailable(locale);
    if (voiceRunRef.current !== runId) return;

    const chosen = chooseVoiceMode({
      nativeSpeech: avail.speech,
      nativeRecording: avail.recording,
      remoteAvailable: Boolean(onTranscribe),
    });
    if (chosen === "unavailable") {
      toast(t("voiceUnavailable"));
      return;
    }

    Keyboard.dismiss();
    feel.tap();
    setAttachMenuOpen(false);
    setMatches([]);
    LayoutAnimation.configureNext(EXPAND_ANIM);

    voicePrefixRef.current = text;
    voiceSpokenRef.current = "";
    voiceModeRef.current = chosen;
    voiceStartedAtRef.current = Date.now();
    setVoiceSpoken("");
    setVoiceElapsedMs(0);
    setVoiceMode(chosen);
    setVoicePhase("listening");

    voiceTimerRef.current = setInterval(() => {
      if (voiceRunRef.current !== runId) return;
      setVoiceElapsedMs(Date.now() - voiceStartedAtRef.current);
    }, 200);

    voiceUnsubRef.current = nativeVoice.subscribe({
      onLevel: ({ level }) => {
        if (voiceRunRef.current !== runId) return;
        voiceLevel.value = withTiming(level, { duration: 75 });
      },
      ...(chosen === "native"
        ? {
            onResult: ({ text: spoken }) => {
              if (voiceRunRef.current !== runId) return;
              voiceSpokenRef.current = spoken;
              setVoiceSpoken(spoken);
            },
            onEnd: ({ text: finalSpoken }) => {
              if (voiceRunRef.current !== runId) return;
              voiceRunRef.current += 1;
              const merged = mergeVoiceTranscript(voicePrefixRef.current, finalSpoken || voiceSpokenRef.current);
              LayoutAnimation.configureNext(EXPAND_ANIM);
              resetVoiceUi();
              change(merged);
              if (merged.trim() && merged !== voicePrefixRef.current) {
                feel.select();
              } else if (!voicePrefixRef.current.trim()) {
                toast(t("voiceNoSpeech"));
              }
            },
            onError: () => {
              if (voiceRunRef.current !== runId) return;
              voiceRunRef.current += 1;
              const fallback = mergeVoiceTranscript(voicePrefixRef.current, voiceSpokenRef.current);
              LayoutAnimation.configureNext(EXPAND_ANIM);
              resetVoiceUi();
              change(fallback);
              toast(t("voiceFailed"));
            },
          }
        : {}),
    });

    const started = chosen === "native"
      ? await nativeVoice.startRecognition(locale)
      : await nativeVoice.startRecording();
    if (voiceRunRef.current !== runId) {
      if (chosen === "native") void nativeVoice.cancelRecognition();
      else void nativeVoice.cancelRecording();
      return;
    }
    if (!started.ok) {
      voiceRunRef.current += 1;
      LayoutAnimation.configureNext(EXPAND_ANIM);
      resetVoiceUi();
      if (started.denied) showPermissionToast(started.denied);
      else if (started.error === "unavailable") toast(t("voiceUnavailable"));
      else toast(t("voiceFailed"));
    }
  };

  const cancelVoice = () => {
    if (!voiceActive) return;
    voiceRunRef.current += 1;
    const activeMode = voiceModeRef.current;
    feel.select();
    LayoutAnimation.configureNext(EXPAND_ANIM);
    resetVoiceUi();
    change(voicePrefixRef.current);
    if (activeMode === "native") void nativeVoice.cancelRecognition();
    else if (activeMode === "remote") void nativeVoice.cancelRecording();
  };

  const finishVoice = async (sendImmediately: boolean) => {
    if (voicePhase !== "listening") return;
    const runId = voiceRunRef.current + 1;
    voiceRunRef.current = runId;
    const activeMode = voiceModeRef.current;
    const prefix = voicePrefixRef.current;
    const latestSpoken = voiceSpokenRef.current;
    const currentAttachments = attachments;
    clearVoiceResources();

    if (activeMode === "native") {
      const stopped = await nativeVoice.stopRecognition();
      if (voiceRunRef.current !== runId) return;
      const finalSpoken = (stopped.text ?? "").trim() || latestSpoken.trim();
      const merged = mergeVoiceTranscript(prefix, finalSpoken);
      LayoutAnimation.configureNext(EXPAND_ANIM);
      resetVoiceUi();
      if (!finalSpoken && !prefix.trim() && !currentAttachments.length) {
        toast(t("voiceNoSpeech"));
        return;
      }
      if (sendImmediately) {
        await submitMessage("send", merged, currentAttachments);
      } else {
        feel.select();
        change(merged);
        input.current?.focus();
      }
      return;
    }

    if (activeMode === "remote" && onTranscribe) {
      feel.select();
      setVoicePhase("transcribing");
      const recorded = await nativeVoice.stopRecording();
      if (voiceRunRef.current !== runId) return;
      if (!recorded.ok) {
        LayoutAnimation.configureNext(EXPAND_ANIM);
        resetVoiceUi();
        toast(t("voiceNoSpeech"));
        return;
      }
      try {
        const spoken = await onTranscribe(recorded, speechLocaleFor(currentLocale()));
        if (voiceRunRef.current !== runId) return;
        const merged = mergeVoiceTranscript(prefix, spoken);
        LayoutAnimation.configureNext(EXPAND_ANIM);
        resetVoiceUi();
        if (!spoken.trim()) {
          change(prefix);
          toast(t("voiceNoSpeech"));
          return;
        }
        if (sendImmediately) {
          await submitMessage("send", merged, currentAttachments);
        } else {
          feel.success();
          change(merged);
          input.current?.focus();
        }
      } catch {
        if (voiceRunRef.current !== runId) return;
        LayoutAnimation.configureNext(EXPAND_ANIM);
        resetVoiceUi();
        change(prefix);
        toast(t("voiceFailed"));
      }
      return;
    }

    LayoutAnimation.configureNext(EXPAND_ANIM);
    resetVoiceUi();
  };

  // Live `/` and `@` autocomplete suggestions.
  const trigger = suggestions && focused ? detectTrigger(text) : null;
  const triggerKey = trigger ? `${trigger.trigger}:${trigger.query}` : "";
  useEffect(() => {
    if (!trigger || !suggestions) {
      setMatches([]);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      void Promise.resolve(suggestions(trigger.trigger, trigger.query))
        .then((items) => { if (alive) setMatches(items.slice(0, 8)); })
        .catch(() => { if (alive) setMatches([]); });
    }, 90);
    return () => { alive = false; clearTimeout(timer); };
  }, [suggestions, triggerKey]);

  const pickSuggestion = (item: ComposerSuggestion) => {
    if (!trigger) return;
    feel.select();
    const next = `${text.slice(0, trigger.start)}${item.insertText}`;
    change(next);
    setMatches([]);
  };

  const handleAttach = async (kind: "image" | "file") => {
    setAttachMenuOpen(false);
    if (!onAttach) return;
    const picked = await onAttach(kind);
    if (!picked) return;
    feel.select();
    LayoutAnimation.configureNext(EXPAND_ANIM);
    setAttachments((prev) => {
      const next = [...prev, picked];
      draftAttachments.set(id, next);
      return next;
    });
  };

  const removeAttachment = (attId: string) => {
    feel.select();
    if (attachments.length === 1) LayoutAnimation.configureNext(EXPAND_ANIM);
    changeAttachments(attachments.filter((a) => a.id !== attId));
  };

  const hasContent = text.trim() !== "" || attachments.length > 0;
  const ready = hasContent && !disabled;
  const toolbar = children?.(false);
  const hasExtra = Boolean(toolbar || onAttach);
  const extra = open ? toolbar : null;
  const twoRows = open && (hasExtra || hasContent);
  const animateIfChanging = (nextFocused: boolean) => {
    const nextOpen = nextFocused || text !== "" || attachments.length > 0 || attachMenuOpen || Boolean(expanded);
    const nextTwoRows = nextOpen && (hasExtra || hasContent);
    if (nextTwoRows !== twoRows) LayoutAnimation.configureNext(EXPAND_ANIM);
  };
  const submit = async (mode: "send" | "steer") => {
    await submitMessage(mode, text, attachments);
  };
  const voicePreview = voiceActive ? mergeVoiceTranscript(voicePrefixRef.current, voiceSpoken) : "";
  const canVoiceSend = voiceMode === "native"
    ? Boolean(voicePreview.trim() || attachments.length > 0)
    : voiceElapsedMs >= 350;
  const stop = onStop ? () => { feel.hold(); onStop(); } : undefined;
  const stillSwap = useReducedMotion();
  /** Send, stop and steer trade places by growing and shrinking where they stand, never by cutting. */
  const swap = stillSwap
    ? { entering: undefined, exiting: undefined, layout: undefined }
    : {
        entering: ZoomIn.duration(DURATION.quick).easing(CRISP_EASE).withInitialValues({ transform: [{ scale: 0.6 }] }),
        exiting: ZoomOut.duration(DURATION.instant),
        layout: LinearTransition.duration(DURATION.base).easing(CRISP_EASE),
      };

  return (
    <View>
      {!voiceActive && matches.length > 0 && trigger ? (
        <Animated.View entering={FadeIn.duration(DURATION.quick)} exiting={FadeOut.duration(DURATION.instant)} style={{ borderBottomWidth: HAIR, borderBottomColor: c.line, maxHeight: 200 }}>
          <Text style={[type.caption, { color: c.ink3, paddingHorizontal: space.l, paddingTop: space.m, paddingBottom: space.xs }]}>
            {t(trigger.trigger === "/" ? "slashCommands" : "mentions")}
          </Text>
          <ScrollView keyboardShouldPersistTaps="always" style={{ maxHeight: 168 }} contentContainerStyle={{ paddingHorizontal: space.s, paddingBottom: space.xs }}>
            {matches.map((item, index) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={joinLabel(item.label, item.description)}
                onPress={() => pickSuggestion(item)}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: space.m,
                  minHeight: 40,
                  paddingHorizontal: space.s,
                  borderRadius: radius.m,
                  borderCurve: "continuous",
                  backgroundColor: pressed ? c.pressed : index === 0 ? c.fill : undefined,
                })}
              >
                <View style={{ width: 26, height: 26, borderRadius: radius.s, alignItems: "center", justifyContent: "center", backgroundColor: index === 0 ? c.surface : c.fill }}>
                  <Icon name={item.icon} size={14} color={c.ink2} />
                </View>
                <Text numberOfLines={1} style={[type.label, { color: c.ink, flexShrink: 0, maxWidth: "55%", fontFamily: trigger.trigger === "@" ? mono : undefined }]}>
                  {item.label}
                </Text>
                {item.description ? (
                  <Text numberOfLines={1} style={[type.caption, { color: c.ink3, flex: 1, fontWeight: "400" }]}>
                    {item.description}
                  </Text>
                ) : null}
              </Pressable>
            ))}
          </ScrollView>
        </Animated.View>
      ) : null}

      {attachments.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: space.m, paddingTop: space.s + 2, gap: space.s }}
        >
          {attachments.map((att) => (
            <Animated.View
              key={att.id}
              entering={ZoomIn.duration(DURATION.base).withInitialValues({ transform: [{ scale: 0.85 }] })}
              exiting={ZoomOut.duration(DURATION.quick)}
              layout={LinearTransition.duration(DURATION.base)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingLeft: att.kind === "image" && att.ref ? 4 : space.s + 2,
                paddingRight: 4,
                paddingVertical: 4,
                borderRadius: radius.m,
                borderCurve: "continuous",
                backgroundColor: c.fill,
                borderWidth: HAIR,
                borderColor: c.line,
                maxWidth: 190,
              }}
            >
              {att.kind === "image" && att.ref ? (
                <Image source={{ uri: att.ref }} accessibilityIgnoresInvertColors style={{ width: 28, height: 28, borderRadius: radius.s }} resizeMode="cover" />
              ) : (
                <Icon name={att.kind === "image" ? "image" : "file"} size={14} color={c.ink2} />
              )}
              <Text numberOfLines={1} ellipsizeMode="middle" style={[type.caption, { color: c.ink, maxWidth: 112 }]}>
                {att.name}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("removeAttachment")}
                hitSlop={6}
                onPress={() => removeAttachment(att.id)}
                style={{ width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" }}
              >
                <Icon name="close" size={12} color={c.ink3} />
              </Pressable>
            </Animated.View>
          ))}
        </ScrollView>
      ) : null}

      {!voiceActive && attachMenuOpen && onAttach ? (
        <Animated.View entering={FadeIn.duration(DURATION.quick)} exiting={FadeOut.duration(DURATION.instant)} style={{ flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: space.m, paddingTop: space.m }}>
          <AttachOption icon="image" label={t("attachImage")} onPress={() => void handleAttach("image")} />
          <AttachOption icon="file" label={t("attachFile")} onPress={() => void handleAttach("file")} />
        </Animated.View>
      ) : null}

      {voiceActive ? (
        <View style={{ paddingBottom: 9 }}>
          <ScrollView
            style={{ maxHeight: low ? 76 : 140 }}
            contentContainerStyle={{ paddingLeft: 18, paddingRight: 16, paddingTop: 14, paddingBottom: 10 }}
          >
            <Text style={{ color: voicePreview ? c.ink : c.ink3, fontSize: 16, lineHeight: 22 }}>
              {voicePhase === "transcribing"
                ? (voicePreview || t("voiceTranscribing"))
                : (voicePreview || t("voiceListeningHint"))}
            </Text>
          </ScrollView>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.s, paddingLeft: 10, paddingRight: 9, paddingTop: 2 }}>
            <RoundButton icon="close" label={t("voiceCancel")} quiet onPress={cancelVoice} />
            <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.s + 2 }}>
              {voicePhase === "transcribing" ? (
                <>
                  <AiuoLoader size={16} />
                  <Text style={[type.note, { color: c.ink2 }]}>{t("voiceTranscribing")}</Text>
                </>
              ) : (
                <>
                  <VoiceWaveform level={voiceLevel} />
                  <Text style={[type.note, { color: c.ink2, fontVariant: ["tabular-nums"], minWidth: 36 }]}>
                    {formatVoiceDuration(voiceElapsedMs)}
                  </Text>
                </>
              )}
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
              {voicePhase === "listening" ? (
                <>
                  <RoundButton icon="check" label={t("voiceDone")} quiet onPress={() => void finishVoice(false)} />
                  <RoundButton icon="send" label={t("voiceSend")} disabled={!canVoiceSend} onPress={() => void finishVoice(true)} />
                </>
              ) : (
                <View style={{ width: 34, height: 34 }} />
              )}
            </View>
          </View>
        </View>
      ) : (
      <View style={twoRows ? { paddingBottom: 9 } : { flexDirection: "row", alignItems: "center", minHeight: LINE, paddingRight: 9 }}>
        <TextInput
          ref={input}
          accessibilityLabel={placeholder}
          placeholder={placeholder}
          {...look}
          value={text}
          onChangeText={change}
          multiline
          autoFocus={autoFocus}
          onFocus={() => { animateIfChanging(true); setFocused(true); }}
          onBlur={() => { animateIfChanging(false); setFocused(false); }}
          textAlignVertical={twoRows ? "top" : "center"}
          style={twoRows
            ? { width: "100%", minWidth: 0, minHeight: 44, maxHeight: low ? 84 : 172, paddingLeft: 18, paddingRight: 16, paddingTop: 14, paddingBottom: 8, color: c.ink, fontSize: 16, lineHeight: 22 }
            : { flex: 1, minWidth: 0, minHeight: LINE, maxHeight: LINE, paddingLeft: 18, paddingRight: space.s, paddingTop: Platform.OS === "android" ? 11 : 15, paddingBottom: Platform.OS === "android" ? 11 : 15, color: c.ink, fontSize: 16, lineHeight: 22, includeFontPadding: false }}
        />
        <View
          style={twoRows
            ? { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.s, paddingLeft: 10, paddingRight: 9, paddingTop: 2 }
            : { flexDirection: "row", alignItems: "center", gap: space.s }}
        >
          {twoRows ? (
            <View style={{ flexDirection: "row", alignItems: "center", flexShrink: 1, gap: space.s }}>
              {onAttach ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("attach")}
                  accessibilityState={{ expanded: attachMenuOpen }}
                  onPress={() => { feel.select(); LayoutAnimation.configureNext(EXPAND_ANIM); setAttachMenuOpen((v) => !v); }}
                  hitSlop={6}
                  style={({ pressed }) => ({
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: attachMenuOpen ? c.ink : c.fill,
                    opacity: pressed ? 0.78 : 1,
                  })}
                >
                  <Icon name={attachMenuOpen ? "close" : "paperclip"} size={16} color={attachMenuOpen ? c.onInk : c.ink2} />
                </Pressable>
              ) : null}
              {extra}
            </View>
          ) : null}
          <Animated.View layout={swap.layout} style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
            {twoRows && text.trim().length >= 300 ? (
              <Text style={[type.micro, { color: c.ink3, fontVariant: ["tabular-nums"] }]}>
                {t("draftTokenEstimate", { count: Math.max(1, Math.ceil(text.trim().length / 3.6)) })}
              </Text>
            ) : null}
            {voiceEnabled ? (
              <Animated.View key="mic" entering={swap.entering} exiting={swap.exiting} layout={swap.layout}>
                <RoundButton icon="mic" label={t("voiceInput")} disabled={disabled} quiet onPress={() => void startVoice()} />
              </Animated.View>
            ) : null}
            {stop ? (
              <Animated.View key="stop" entering={swap.entering} exiting={swap.exiting} layout={swap.layout}>
                <RoundButton icon="stop" label={t("stop")} onPress={stop} quiet={hasContent} />
              </Animated.View>
            ) : null}
            {stop && onSteer && hasContent ? (
              <Animated.View key="steer" entering={swap.entering} exiting={swap.exiting} layout={swap.layout}>
                <RoundButton icon="zap" label={t("steer")} disabled={!ready} quiet onPress={() => void submit("steer")} />
              </Animated.View>
            ) : null}
            {(stop && !hasContent) || (voiceEnabled && !stop && !hasContent) ? null : (
              <Animated.View key="send" entering={swap.entering} exiting={swap.exiting} layout={swap.layout}>
                <RoundButton icon="send" label={t("send")} disabled={!ready} onPress={() => void submit("send")} />
              </Animated.View>
            )}
          </Animated.View>
        </View>
      </View>
      )}
    </View>
  );
}
