import { feel } from "./feel";
import { createContext, use, useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Switch, Text, TextInput, View, type StyleProp, type TextInputInstance, type TextInputProps, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from "react-native-reanimated";

import { joinLabel, t } from "@/i18n";
import { TAP, palettes, radius, space, type, useTheme } from "@/theme";

import { AiuoLoader } from "./AiuoLoader";
import { GLASS, Glass } from "./Glass";
import { Icon, type IconName } from "./Icon";
import { Breathe, CRISP_EASE, DURATION, Rise, SLIDE_SPRING, usePressScale } from "./motion";

export const HAIR = StyleSheet.hairlineWidth;

/**
 * How every text field shows its caret, its selection and an empty state. Android paints the selection over the words, so it
 * gets a faint one, and would cover a phone on its side with an editor of its own.
 */
export function useFieldLook(): TextInputProps {
  const { c, dark } = useTheme();
  return { placeholderTextColor: c.ink2, keyboardAppearance: dark ? "dark" : "light", cursorColor: c.ink, selectionHandleColor: c.ink, selectionColor: Platform.OS === "android" ? `${c.ink}2E` : c.ink, disableFullscreenUI: true };
}

/** An icon to press on a surface that is already there. Alone over content it needs a `GlassButton`. */
export function IconButton({ name, label, onPress, disabled, color, size = 22, box = TAP, bare }: {
  name: IconName; label: string; onPress(): void; disabled?: boolean | undefined; color?: string; size?: number; box?: number; /** On glass, which answers the finger itself. */ bare?: boolean;
}) {
  const { c } = useTheme();
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.88, Boolean(disabled));
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} onPress={onPress} onPressIn={onPressIn} onPressOut={onPressOut} hitSlop={Math.max(0, (TAP - box) / 2)}
      style={({ pressed }) => ({ width: box, height: box, borderRadius: box / 2, alignItems: "center", justifyContent: "center", backgroundColor: pressed && !(bare && GLASS) ? c.fill : undefined })}
    >
      <Animated.View style={[{ opacity: disabled ? 0.35 : 1 }, animatedStyle]}><Icon name={name} size={size} color={color ?? c.ink} /></Animated.View>
    </Pressable>
  );
}

export type Control = { name: IconName; label: string; onPress(): void; disabled?: boolean };
/** Controls that belong together share one piece of glass. */
export function GlassGroup({ controls, size = TAP, low = size === TAP, night = false }: { controls: readonly Control[]; size?: number; low?: boolean; /** Over a camera picture, which is dark in every theme. */ night?: boolean }) {
  return (
    <Glass interactive low={low} night={night} style={{ flexDirection: "row", height: size, borderRadius: size / 2 }}>
      {controls.map((control) => <IconButton key={control.name} {...control} {...(night ? { color: palettes.dark.ink } : {})} box={size} bare />)}
    </Glass>
  );
}
export const GlassButton = ({ size, night, ...control }: Control & { size?: number; night?: boolean }) => <GlassGroup controls={[control]} {...(size ? { size } : {})} {...(night ? { night } : {})} />;

export function Button({ label, onPress, kind = "secondary", icon, busy, disabled, compact, style }: {
  label: string; onPress(): void; kind?: "primary" | "secondary" | "danger" | "plain"; icon?: IconName; busy?: boolean; disabled?: boolean; compact?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const { c, dark } = useTheme();
  const inCard = use(Inset);
  const off = Boolean(disabled || busy);
  /** Out of use it is grey like the rest, never see-through: it may float over content. */
  const idle = off && !busy;
  const ink = idle ? c.ink3 : kind === "primary" || kind === "danger" ? c.onInk : c.ink;
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.97, off);
  const secondaryBorder = dark ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.07)";
  const bg = kind === "plain"
    ? undefined
    : idle
      ? (inCard ? (dark ? c.plate : c.fill) : c.fill)
      : kind === "secondary"
        ? (inCard ? (dark ? c.pressed : c.surface) : c.fill)
        : kind === "danger"
          ? c.danger
          : c.ink;
  return (
    <Animated.View style={[style, animatedStyle]}>
      <Pressable
        accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off, busy: Boolean(busy) }} disabled={off} onPress={onPress} onPressIn={onPressIn} onPressOut={onPressOut}
        style={({ pressed }) => ({
          minHeight: compact ? 44 : 48,
          paddingHorizontal: compact ? space.m + 2 : space.l,
          paddingVertical: compact ? 10 : space.m,
          borderRadius: compact ? 14 : 15,
          borderCurve: "continuous",
          borderWidth: (kind === "secondary" && !idle) || (inCard && idle && kind !== "plain") ? HAIR : 0,
          borderColor: secondaryBorder,
          flexDirection: "row",
          gap: 7,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: bg,
          opacity: pressed ? 0.82 : 1,
        })}
      >
        {busy ? <AiuoLoader size={15} tone={kind === "primary" || kind === "danger" ? "mono" : "brand"} color={ink} /> : icon ? <Icon name={icon} size={compact ? 17 : 18} color={ink} weight={1.75} /> : null}
        <Text numberOfLines={1} style={[type.row, { fontSize: compact ? 14.5 : 15.5, color: ink, fontWeight: "600", flexShrink: 1, textAlign: "center", includeFontPadding: false }]}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

const Inset = createContext(false);

/** A line of a list. It reaches across its page or sheet; a hairline is all that separates it from the next. */
export function Row({ title, note, icon, mark, right, onPress, selected, last, danger, label, more, role = "button" }: {
  title: string; note?: string | null; icon?: IconName; /** In place of the icon. */ mark?: ReactNode; right?: ReactNode; onPress?(): void; selected?: boolean; last?: boolean; danger?: boolean; label?: string;
  /** It opens a page of its own. */ more?: boolean; role?: "button" | "radio" | "checkbox";
}) {
  const { c, dark } = useTheme();
  const inCard = use(Inset);
  const still = useReducedMotion();
  const lit = useSharedValue(0);
  const wash = useAnimatedStyle(() => ({ opacity: lit.value }));
  // The wash arrives under the finger at once and lingers a beat on release, so a quick tap still registers.
  const press = (down: boolean) => {
    lit.value = still ? (down ? 1 : 0) : withTiming(down ? 1 : 0, { duration: down ? DURATION.instant : DURATION.base, easing: CRISP_EASE });
  };
  const lead = mark ?? (icon ? <Icon name={icon} size={inCard ? 19 : 21} color={danger ? c.danger : inCard ? c.ink2 : c.ink} weight={inCard ? 1.65 : 1.75} /> : null);
  const padX = inCard ? space.l : space.xl;
  const divider = inCard ? (dark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.055)") : c.line;
  const body = (
    <View style={{ flexDirection: "row", alignItems: "stretch", gap: inCard ? space.m + 2 : space.l, paddingLeft: padX }}>
      {onPress ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: inCard ? c.pressed : c.fill }, wash]} /> : null}
      {lead ? <View style={{ width: inCard ? 22 : 24, alignItems: "center", justifyContent: "center" }}>{lead}</View> : null}
      <View style={{ flex: 1, minHeight: inCard ? 52 : 54, flexDirection: "row", alignItems: "center", gap: space.m, paddingVertical: space.s + 2, paddingRight: padX, borderBottomWidth: last ? 0 : HAIR, borderBottomColor: divider }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={2} style={[type.row, { fontSize: inCard ? 15.5 : 16, color: danger ? c.danger : c.ink }]}>{title}</Text>
          {note ? <Text numberOfLines={2} style={[type.note, { color: c.ink2 }]}>{note}</Text> : null}
        </View>
        {right}
        {selected ? <Icon name="check" size={19} color={c.ink} weight={2.2} /> : null}
        {more ? <View style={{ opacity: 0.6 }}><Icon name="next" size={15} color={c.ink3} weight={1.65} /></View> : null}
      </View>
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={label ?? joinLabel(title, note)} accessibilityState={selected === undefined ? {} : role === "button" ? { selected } : { checked: selected }} onPress={onPress} onPressIn={() => press(true)} onPressOut={() => press(false)}>
      {body}
    </Pressable>
  );
}

/** Lines that belong together, under a name. Space sets them apart, not a box. */
export function Group({ title, children, action }: { title?: string; children: ReactNode; action?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View>
      {title ? (
        <View style={{ flexDirection: "row", alignItems: "center", minHeight: 36, paddingLeft: space.xl, paddingRight: space.m }}>
          <Text accessibilityRole="header" style={[type.label, { color: c.ink2, flex: 1 }]}>{title}</Text>
          {action}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** Softly grouped inset card section for dense settings, consoles, and storage pages. */
export function InsetGroup({ title, note, children, action }: { title?: string; note?: string; children: ReactNode; action?: ReactNode }) {
  const { c, dark } = useTheme();
  const cardBorder = dark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.055)";
  return (
    <View style={{ gap: 6 }}>
      {title || action ? (
        <View style={{ flexDirection: "row", alignItems: "center", minHeight: 28, paddingLeft: space.xl, paddingRight: space.l }}>
          {title ? <Text accessibilityRole="header" style={[type.caption, { fontSize: 12.5, fontWeight: "600", color: c.ink3, letterSpacing: 0.1, flex: 1 }]}>{title}</Text> : <View style={{ flex: 1 }} />}
          {action}
        </View>
      ) : null}
      <View
        style={{
          marginHorizontal: space.l,
          borderRadius: 18,
          borderCurve: "continuous",
          backgroundColor: dark ? c.fill : c.rail,
          borderWidth: HAIR,
          borderColor: cardBorder,
          overflow: "hidden",
        }}
      >
        <Inset value>{children}</Inset>
      </View>
      {note ? (
        <Text style={[type.note, { color: c.ink3, paddingHorizontal: space.xl, paddingTop: 2, lineHeight: 19 }]}>{note}</Text>
      ) : null}
    </View>
  );
}

export function Field({ label, error, hint, monospaced, right, titled, autoFocus, ...input }: TextInputProps & { label: string; /** What stands above it says what goes in, so the label is only read out. */ titled?: boolean; error?: string | null; hint?: string; monospaced?: boolean; right?: ReactNode }) {
  const { c, dark } = useTheme();
  const inCard = use(Inset);
  const look = useFieldLook();
  const [focused, setFocused] = useState(false);
  const field = useRef<TextInputInstance>(null);
  // Asked for, not handed on: with `autoFocus` iOS leaves out `selectTextOnFocus`.
  useEffect(() => { if (autoFocus) field.current?.focus(); }, []);
  const restingBorder = dark ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.07)";
  const bg = inCard ? (dark ? c.plate : c.surface) : c.fill;
  const multiline = Boolean(input.multiline);
  return (
    <View style={{ gap: 6 }}>
      {titled ? null : <Text style={[type.caption, { fontSize: 12.5, fontWeight: "600", color: c.ink2 }]}>{label}</Text>}
      <View
        style={{
          flexDirection: "row",
          alignItems: multiline ? "flex-start" : "center",
          borderRadius: radius.m,
          borderCurve: "continuous",
          backgroundColor: bg,
          borderWidth: error || focused ? 1.5 : HAIR,
          borderColor: error ? c.danger : focused ? c.ink : restingBorder,
        }}
      >
        <TextInput
          ref={field}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          {...look}
          {...input}
          onFocus={(event) => { setFocused(true); input.onFocus?.(event); }}
          onBlur={(event) => { setFocused(false); input.onBlur?.(event); }}
          textAlignVertical={input.textAlignVertical ?? (multiline ? "top" : "center")}
          style={[
            {
              flex: 1,
              minHeight: multiline ? 96 : 48,
              paddingHorizontal: space.m + 2,
              paddingVertical: multiline ? space.m : Platform.OS === "android" ? 10 : space.m,
              color: c.ink,
              fontSize: 15.5,
            },
            monospaced && { ...type.code, fontSize: 14.5, lineHeight: multiline ? 21 : undefined },
            input.style,
          ]}
        />
        {right ? <View style={multiline ? { paddingTop: space.xs } : undefined}>{right}</View> : null}
      </View>
      {error ? <Text accessibilityLiveRegion="polite" style={[type.note, { color: c.danger }]}>{error}</Text> : hint ? <Text style={[type.note, { color: c.ink2, lineHeight: 19 }]}>{hint}</Text> : null}
    </View>
  );
}

/** What a search field looks like wherever it stands: on `fill` in a page, or on glass at the bottom. */
export function Search({ value, onChange, placeholder, autoFocus, onGlass }: { value: string; onChange(text: string): void; placeholder: string; autoFocus?: boolean; onGlass?: boolean }) {
  const { c, dark } = useTheme();
  const inCard = use(Inset);
  const look = useFieldLook();
  const restingBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  return (
    <View
      style={{
        flex: 1,
        height: onGlass ? 52 : 42,
        flexDirection: "row",
        alignItems: "center",
        gap: space.s,
        paddingLeft: space.l,
        paddingRight: value ? space.xs : space.l,
        borderRadius: onGlass ? 26 : 14,
        borderCurve: "continuous",
        backgroundColor: onGlass ? undefined : inCard ? (dark ? c.plate : c.surface) : c.fill,
        borderWidth: onGlass ? 0 : HAIR,
        borderColor: restingBorder,
      }}
    >
      <Icon name="search" size={17} color={c.ink3} />
      <TextInput
        accessibilityLabel={placeholder}
        placeholder={placeholder}
        {...look}
        value={value}
        onChangeText={onChange}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect={false}
        maxFontSizeMultiplier={1.6}
        returnKeyType="search"
        textAlignVertical="center"
        style={{ flex: 1, height: "100%", paddingVertical: 0, color: c.ink, fontSize: 15.5, includeFontPadding: false }}
      />
      {value ? <IconButton name="close" label={t("clear")} size={16} box={34} color={c.ink3} onPress={() => onChange("")} /> : null}
    </View>
  );
}

/** Two or three words to choose between, side by side. */
export function Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: ReadonlyArray<{ value: T; label: string }>; value: T; onChange(value: T): void }) {
  const { c, dark } = useTheme();
  const inCard = use(Inset);
  const still = useReducedMotion();
  const [width, setWidth] = useState(0);
  const step = (width - 6) / options.length;
  const at = Math.max(0, options.findIndex((option) => option.value === value));
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: still ? at * step : withSpring(at * step, SLIDE_SPRING) }] }));
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)} style={{ flexDirection: "row", padding: 3, borderRadius: radius.m + 1, borderCurve: "continuous", backgroundColor: inCard ? (dark ? c.plate : c.pressed) : c.fill }}>
      {width ? <Animated.View style={[{ position: "absolute", left: 3, top: 3, bottom: 3, width: step, borderRadius: radius.m - 2, borderCurve: "continuous", backgroundColor: dark ? c.pressed : c.surface, boxShadow: "0 1px 3px rgba(0,0,0,0.12)" }, thumb]} /> : null}
      {options.map((option) => {
        const picked = option.value === value;
        return (
          <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ checked: picked }} onPress={() => { if (!picked) feel.select(); onChange(option.value); }}
            style={{ flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", paddingHorizontal: space.xs }}>
            <Text numberOfLines={2} style={[type.label, { color: picked ? c.ink : c.ink2, textAlign: "center" }]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A themed native switch for instant on/off desktop controls. */
export function Toggle({ value, onChange, disabled, label }: { value: boolean; onChange(next: boolean): void; disabled?: boolean; label: string }) {
  const { c, dark } = useTheme();
  return (
    <Switch
      accessibilityLabel={label}
      value={value}
      disabled={disabled}
      onValueChange={(next) => { feel.select(); onChange(next); }}
      trackColor={{ false: c.pressed, true: c.ink }}
      thumbColor={Platform.OS === "android" ? (value ? c.onInk : c.surface) : dark && value ? c.onInk : undefined}
      ios_backgroundColor={c.pressed}
    />
  );
}

/** The shape of a list still on its way: rows that breathe where rows will be. */
export function Skeleton({ rows = 4, mark = true }: { rows?: number; mark?: boolean }) {
  const { c } = useTheme();
  const shares = [0.62, 0.44, 0.7, 0.52, 0.58, 0.4];
  return (
    <Breathe>
      <View accessible accessibilityLabel={t("loading")} accessibilityState={{ busy: true }} style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
        {shares.slice(0, rows).map((share, index) => (
          <View key={index} style={{ flexDirection: "row", alignItems: "center", gap: space.m, minHeight: 56 }}>
            {mark ? <View style={{ width: 30, height: 30, borderRadius: 9, borderCurve: "continuous", backgroundColor: c.fill }} /> : null}
            <View style={{ flex: 1, gap: 7 }}>
              <View style={{ width: `${share * 100}%`, height: 13, borderRadius: 5, backgroundColor: c.fill }} />
              <View style={{ width: "34%", height: 10, borderRadius: 4, backgroundColor: c.fill }} />
            </View>
          </View>
        ))}
      </View>
    </Breathe>
  );
}

/**
 * A conversation on its way: the rhythm of one — your message on the right, the
 * reply as lines of text on the left — settled at the bottom where the latest
 * turn will land, so the real transcript replaces it without the eye moving.
 */
export function ThreadSkeleton({ bottom = 0 }: { bottom?: number }) {
  const { c } = useTheme();
  const bubble = (share: number) => (
    <View style={{ alignSelf: "flex-end", width: `${share * 100}%`, height: 40, borderRadius: radius.l, borderBottomRightRadius: 6, borderCurve: "continuous", backgroundColor: c.fill }} />
  );
  const reply = (shares: number[]) => (
    <View style={{ gap: 9 }}>
      {shares.map((share, index) => (
        <View key={index} style={{ width: `${share * 100}%`, height: 12, borderRadius: 5, backgroundColor: c.fill }} />
      ))}
    </View>
  );
  return (
    <Breathe style={{ flex: 1 }}>
      <View
        accessible
        accessibilityLabel={t("loading")}
        accessibilityState={{ busy: true }}
        style={{ flex: 1, justifyContent: "flex-end", gap: space.xl, paddingHorizontal: space.l, paddingBottom: bottom + space.xl }}
      >
        {bubble(0.56)}
        {reply([0.92, 0.86, 0.58])}
        {bubble(0.38)}
        {reply([0.88, 0.72])}
      </View>
    </Breathe>
  );
}

/** Earlier turns on their way, at the top of a thread: two quiet lines where they will land, in place of a spinner. */
export function OlderSkeleton() {
  const { c } = useTheme();
  return (
    <Breathe>
      <View accessible accessibilityLabel={t("older")} accessibilityState={{ busy: true }} style={{ gap: 9, paddingHorizontal: space.l, paddingVertical: space.l }}>
        <View style={{ width: "72%", height: 12, borderRadius: 5, backgroundColor: c.fill }} />
        <View style={{ width: "48%", height: 12, borderRadius: 5, backgroundColor: c.fill }} />
      </View>
    </Breathe>
  );
}

/** A state in place of content: what is so, and the one thing to do about it. */
export function Empty({ icon, text, note, meta, action }: { icon?: IconName; text: string; note?: string; meta?: ReactNode; action?: ReactNode }) {
  const { c, dark } = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={{ alignItems: "center", gap: space.l, paddingHorizontal: space.xl, paddingVertical: space.xl }}>
      {icon ? (
        <Rise order={0}>
          <View
            style={{
              width: 58,
              height: 58,
              borderRadius: 18,
              borderCurve: "continuous",
              backgroundColor: c.fill,
              borderWidth: HAIR,
              borderColor: dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name={icon} size={24} color={c.ink2} weight={1.55} />
          </View>
        </Rise>
      ) : null}
      <Rise order={1} style={{ alignItems: "center", gap: space.s, maxWidth: 300 }}>
        <Text accessibilityRole="header" style={[type.lead, { fontSize: 18, lineHeight: 24, letterSpacing: -0.3, color: c.ink, textAlign: "center" }]}>{text}</Text>
        {note ? <Text style={[type.callout, { lineHeight: 21, color: c.ink2, textAlign: "center" }]}>{note}</Text> : null}
        {meta ? <View style={{ paddingTop: 2 }}>{meta}</View> : null}
      </Rise>
      {action ? <Rise order={2} style={{ width: "100%", maxWidth: 324, alignItems: "center", paddingTop: space.xs }}>{action}</Rise> : null}
    </View>
  );
}

/**
 * A word of state next to a title. Three tones and no more: `signal` only where
 * the user is needed, `ink` for work in motion, `quiet` for everything else.
 */
export function Tag({ label, tone = "quiet" }: { label: string; tone?: "signal" | "danger" | "ink" | "quiet" }) {
  const { c, dark } = useTheme();
  const inCard = use(Inset);
  const backgroundColor = tone === "signal"
    ? c.signalWash
    : tone === "danger"
      ? c.dangerWash
      : inCard
        ? (dark ? c.pressed : c.surface)
        : c.fill;
  const color = tone === "signal" ? c.signal : tone === "danger" ? c.danger : tone === "ink" ? c.ink : c.ink2;
  const borderColor = tone === "signal"
    ? `${c.signal}28`
    : tone === "danger"
      ? `${c.danger}28`
      : inCard
        ? (dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)")
        : "transparent";
  return (
    <View style={{ minHeight: 20, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, borderCurve: "continuous", borderWidth: borderColor === "transparent" ? 0 : HAIR, borderColor, justifyContent: "center", backgroundColor }}>
      <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[type.micro, { color, includeFontPadding: false }]}>{label}</Text>
    </View>
  );
}

/**
 * The verb a row will carry out when pressed, drawn as a capsule so it reads as
 * something to do rather than a value. The row itself takes the press.
 */
export function RowAction({ label, busy }: { label: string; busy?: boolean }) {
  const { c, dark } = useTheme();
  const inCard = use(Inset);
  return (
    <View
      style={{
        height: 30,
        minWidth: 56,
        paddingHorizontal: space.m,
        borderRadius: 15,
        borderCurve: "continuous",
        borderWidth: HAIR,
        borderColor: dark ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.07)",
        flexDirection: "row",
        gap: 6,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: inCard ? (dark ? c.pressed : c.surface) : c.fill,
      }}
    >
      {busy ? <AiuoLoader size={13} tone="brand" /> : null}
      <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[type.label, { color: busy ? c.ink2 : c.ink, includeFontPadding: false }]}>{label}</Text>
    </View>
  );
}

/** Whether a computer answers, as a word and a dot: quiet when all is well, the signal only when the user must step in. */
export function LinkState({ label, tone }: { label: string; tone: "online" | "waiting" | "needs" }) {
  const { c } = useTheme();
  const color = tone === "needs" ? c.signal : tone === "online" ? c.ink : c.ink3;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color, opacity: tone === "waiting" ? 0.6 : 1 }} />
      <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[type.caption, { color: tone === "needs" ? c.signal : c.ink2, includeFontPadding: false }]}>{label}</Text>
    </View>
  );
}
