import { feel } from "./feel";
import { useCallback, useEffect, useRef, useState } from "react";
import { Image, Linking, Pressable, ScrollView, Text, TextInput, View, type GestureResponderEvent, type LayoutChangeEvent } from "react-native";

import { errorText, t } from "@/i18n";
import { newId } from "@/lib/id";
import type { MachineLink } from "@/machines/link";
import { errorCode } from "@/machines/remote-conversation";
import type { RacpResult } from "@/racp";
import { mono, radius, space, type, useTheme } from "@/theme";

import { AiuoLoader } from "./AiuoLoader";
import { Button, Empty, HAIR, IconButton } from "./controls";
import { Icon } from "./Icon";
import { ScalePressable } from "./motion";
import { Sheet } from "./Sheet";
import { toast } from "./toast";

type BrowserPage = RacpResult<"browser/getPages">["pages"][number];
type BrowserPicture = NonNullable<RacpResult<"browser/getFrame">["picture"]>;

const POLL_MS = 1_000;

/**
 * Live interactive remote browser inspector (`browser/getPages` + `browser/getFrame` +
 * `browser/navigate` + `browser/action` + `browser/input`).
 * Lets the user watch what the computer's browser tab is showing, tap directly on
 * the viewport to click, navigate to a URL, or send text into the focused input.
 */
export function LiveBrowserSheet({
  open,
  link,
  sessionId,
  onClose,
}: {
  open: boolean;
  link: MachineLink;
  sessionId: string;
  onClose(): void;
}) {
  const { c, dark } = useTheme();
  const cardBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";

  const [pages, setPages] = useState<BrowserPage[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [pageState, setPageState] = useState<BrowserPage | null>(null);
  const [picture, setPicture] = useState<BrowserPicture | null>(null);
  const [loading, setLoading] = useState(false);
  const [urlDraft, setUrlDraft] = useState("");
  const [textDraft, setTextDraft] = useState("");
  const [sendingInput, setSendingInput] = useState(false);
  const [tapRipple, setTapRipple] = useState<{ x: number; y: number } | null>(null);

  const frameTagRef = useRef<string | undefined>(undefined);
  const inFlightRef = useRef(false);
  const stageSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const editingUrlRef = useRef(false);

  const canNavigate = link.supports("browser/navigate");
  const canAction = link.supports("browser/action");
  const canInput = link.supports("browser/input");

  const loadPages = useCallback(async () => {
    setLoading(true);
    try {
      const res = await link.call("browser/getPages", { sessionId });
      const list = (res.pages ?? []).filter((p) => Boolean(p.tabId));
      setPages(list);
      if (list.length > 0) {
        const current = list.find((p) => p.tabId === activeTabId) ?? list[0]!;
        setActiveTabId(current.tabId ?? null);
        setPageState(current);
        if (!editingUrlRef.current) setUrlDraft(current.url || "");
      } else {
        setActiveTabId(null);
        setPageState(null);
        setPicture(null);
      }
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setLoading(false);
    }
  }, [activeTabId, link, sessionId]);

  const pollFrame = useCallback(async (tabId: string, resetTag = false) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const after = resetTag ? undefined : frameTagRef.current;
      const frame = await link.call("browser/getFrame", {
        sessionId,
        tabId,
        ...(after ? { after } : {}),
      });
      if (frame.tag) frameTagRef.current = frame.tag;
      if (frame.state) {
        setPageState(frame.state);
        if (!editingUrlRef.current) setUrlDraft(frame.state.url || "");
      }
      if (frame.picture) setPicture(frame.picture);
    } catch {
      // Transient frame poll errors are ignored; next tick retries.
    } finally {
      inFlightRef.current = false;
    }
  }, [link, sessionId]);

  useEffect(() => {
    if (!open) {
      frameTagRef.current = undefined;
      setPicture(null);
      setTapRipple(null);
      return;
    }
    void loadPages();
  }, [loadPages, open]);

  useEffect(() => {
    if (!open || !activeTabId) return;
    frameTagRef.current = undefined;
    void pollFrame(activeTabId, true);
    const timer = setInterval(() => {
      void pollFrame(activeTabId);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [activeTabId, open, pollFrame]);

  const runAction = async (action: "back" | "forward" | "reload" | "stop") => {
    if (!activeTabId || !canAction) return;
    feel.select();
    try {
      await link.call("browser/action", { sessionId, tabId: activeTabId, action });
      setTimeout(() => { void pollFrame(activeTabId, true); }, 250);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const navigateTo = async () => {
    const raw = urlDraft.trim();
    if (!raw || !canNavigate) return;
    const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    feel.select();
    editingUrlRef.current = false;
    try {
      const res = await link.call(
        "browser/navigate",
        { sessionId, ...(activeTabId ? { tabId: activeTabId } : {}), url: normalized },
        { idempotencyKey: newId() },
      );
      if (res.tabId) setActiveTabId(res.tabId);
      if (res.state) {
        setPageState(res.state);
        setUrlDraft(res.state.url || normalized);
      }
      setTimeout(() => {
        const target = res.tabId || activeTabId;
        if (target) void pollFrame(target, true);
      }, 400);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const handleStageLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    stageSizeRef.current = { width, height };
  };

  const handleStageTap = async (e: GestureResponderEvent) => {
    if (!activeTabId || !canInput) return;
    const { width, height } = stageSizeRef.current;
    if (width <= 0 || height <= 0) return;
    const { locationX, locationY } = e.nativeEvent;
    const x = Math.max(0, Math.min(1, locationX / width));
    const y = Math.max(0, Math.min(1, locationY / height));
    feel.tap();
    setTapRipple({ x: locationX, y: locationY });
    setTimeout(() => setTapRipple(null), 420);
    try {
      await link.call(
        "browser/input",
        { sessionId, tabId: activeTabId, input: { type: "tap", x, y } },
        { idempotencyKey: newId() },
      );
      setTimeout(() => { void pollFrame(activeTabId, true); }, 250);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const sendTextInput = async (submitEnter = false) => {
    if (!activeTabId || !canInput || sendingInput) return;
    const text = textDraft;
    if (!text && !submitEnter) return;
    setSendingInput(true);
    try {
      if (text) {
        await link.call(
          "browser/input",
          { sessionId, tabId: activeTabId, input: { type: "text", text } },
          { idempotencyKey: newId() },
        );
        setTextDraft("");
      }
      if (submitEnter) {
        await link.call(
          "browser/input",
          { sessionId, tabId: activeTabId, input: { type: "key", key: "Enter" } },
          { idempotencyKey: newId() },
        );
      }
      setTimeout(() => { void pollFrame(activeTabId, true); }, 250);
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setSendingInput(false);
    }
  };

  const scrollViewport = async (dy: number) => {
    if (!activeTabId || !canInput) return;
    feel.select();
    try {
      await link.call(
        "browser/input",
        { sessionId, tabId: activeTabId, input: { type: "scroll", x: 0.5, y: 0.5, dx: 0, dy } },
        { idempotencyKey: newId() },
      );
      setTimeout(() => { void pollFrame(activeTabId, true); }, 250);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const sendSpecialKey = async (key: "Escape" | "Tab" | "Backspace") => {
    if (!activeTabId || !canInput) return;
    feel.tap();
    try {
      await link.call(
        "browser/input",
        { sessionId, tabId: activeTabId, input: { type: "key", key } },
        { idempotencyKey: newId() },
      );
      setTimeout(() => { void pollFrame(activeTabId, true); }, 220);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const canOpenExternal = Boolean(pageState?.url && /^https?:\/\//i.test(pageState.url));

  return (
    <Sheet
      open={open}
      docked
      centered
      tall
      keepKeyboard
      title={pageState?.title || t("liveBrowserTitle")}
      note={pageState?.url || t("liveBrowserNote")}
      onClose={onClose}
    >
      <View style={{ flex: 1, paddingHorizontal: space.l, gap: space.s }}>
        {pages.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space.xs }}>
            {pages.map((p, idx) => {
              const selected = p.tabId === activeTabId;
              return (
                <ScalePressable
                  key={p.tabId ?? idx}
                  scaleTo={0.96}
                  onPress={() => {
                    feel.select();
                    if (p.tabId) {
                      setActiveTabId(p.tabId);
                      setPageState(p);
                      setPicture(null);
                    }
                  }}
                  style={{
                    maxWidth: 160,
                    height: 30,
                    paddingHorizontal: 11,
                    borderRadius: 15,
                    borderWidth: selected ? 0 : HAIR,
                    borderColor: cardBorder,
                    backgroundColor: selected ? c.ink : c.fill,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text numberOfLines={1} style={[type.caption, { color: selected ? c.onInk : c.ink2, fontWeight: selected ? "600" : "500" }]}>
                    {p.title || p.url || `#${idx + 1}`}
                  </Text>
                </ScalePressable>
              );
            })}
          </ScrollView>
        ) : null}

        {/* Address & navigation toolbar */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {canAction && activeTabId ? (
            <>
              <IconButton name="back" label={t("back")} size={16} box={34} disabled={!pageState?.canGoBack} onPress={() => void runAction("back")} />
              <IconButton name="next" label={t("next")} size={16} box={34} disabled={!pageState?.canGoForward} onPress={() => void runAction("forward")} />
              <IconButton
                name={pageState?.isLoading ? "close" : "retry"}
                label={pageState?.isLoading ? t("stop") : t("retry")}
                size={15}
                box={34}
                onPress={() => void runAction(pageState?.isLoading ? "stop" : "reload")}
              />
            </>
          ) : null}
          <View
            style={{
              flex: 1,
              height: 36,
              borderRadius: radius.m,
              borderCurve: "continuous",
              borderWidth: HAIR,
              borderColor: cardBorder,
              backgroundColor: c.fill,
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: 10,
            }}
          >
            <TextInput
              value={urlDraft}
              onChangeText={setUrlDraft}
              onFocus={() => { editingUrlRef.current = true; }}
              onBlur={() => { editingUrlRef.current = false; }}
              onSubmitEditing={() => void navigateTo()}
              editable={canNavigate}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="go"
              placeholder={t("liveBrowserUrlPlaceholder")}
              placeholderTextColor={c.ink3}
              style={[type.codeSmall, { flex: 1, color: c.ink, paddingVertical: 0, fontFamily: mono }]}
            />
            {pageState?.isLoading ? <View style={{ marginLeft: 4 }}><AiuoLoader size={13} /></View> : null}
          </View>
          {canOpenExternal ? (
            <IconButton
              name="globe"
              label={t("liveBrowserOpenExternal")}
              size={15}
              box={34}
              onPress={() => {
                if (pageState?.url) void Linking.openURL(pageState.url).catch(() => undefined);
              }}
            />
          ) : null}
          <IconButton name="retry" label={t("retry")} size={15} box={34} onPress={() => void loadPages()} />
        </View>

        {/* Viewport stage */}
        {loading && !activeTabId ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            <AiuoLoader size={26} glow />
          </View>
        ) : !activeTabId ? (
          <View style={{ flex: 1, justifyContent: "center" }}>
            <Empty
              icon="globe"
              text={t("liveBrowserEmpty")}
              action={canNavigate && urlDraft.trim() ? <Button compact kind="primary" label={t("next")} onPress={() => void navigateTo()} /> : undefined}
            />
          </View>
        ) : (
          <View style={{ flex: 1, gap: space.xs }}>
            <Pressable
              onLayout={handleStageLayout}
              onPress={(e) => void handleStageTap(e)}
              disabled={!canInput}
              style={{
                flex: 1,
                borderRadius: 14,
                borderCurve: "continuous",
                borderWidth: HAIR,
                borderColor: cardBorder,
                backgroundColor: dark ? c.plate : c.rail,
                overflow: "hidden",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {picture ? (
                <Image
                  source={{ uri: `data:${picture.mimeType};base64,${picture.data}` }}
                  resizeMode="contain"
                  style={{ width: "100%", height: "100%" }}
                />
              ) : (
                <AiuoLoader size={26} glow />
              )}
              {tapRipple ? (
                <View
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    left: tapRipple.x - 14,
                    top: tapRipple.y - 14,
                    width: 28,
                    height: 28,
                    borderRadius: 14,
                    borderWidth: 2,
                    borderColor: c.signal,
                    backgroundColor: c.surface,
                    opacity: 0.75,
                  }}
                />
              ) : null}
            </Pressable>

            {canInput ? (
              <View style={{ gap: 6 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.s }}>
                  <Text numberOfLines={1} style={[type.caption, { color: c.ink3, flex: 1 }]}>
                    {t("liveBrowserTapHint")}
                  </Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    {(["Escape", "Tab", "Backspace"] as const).map((k) => (
                      <ScalePressable
                        key={k}
                        scaleTo={0.94}
                        onPress={() => void sendSpecialKey(k)}
                        style={{
                          height: 26,
                          paddingHorizontal: 8,
                          borderRadius: 8,
                          borderWidth: HAIR,
                          borderColor: cardBorder,
                          backgroundColor: c.fill,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={[type.micro, { color: c.ink2, fontFamily: mono, fontWeight: "600" }]}>
                          {k === "Escape" ? "Esc" : k === "Backspace" ? "⌫" : k}
                        </Text>
                      </ScalePressable>
                    ))}
                    <IconButton name="up" label={t("scrollUp")} size={14} box={28} onPress={() => void scrollViewport(-4)} />
                    <IconButton name="down" label={t("scrollDown")} size={14} box={28} onPress={() => void scrollViewport(4)} />
                  </View>
                </View>

                <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
                  <View
                    style={{
                      flex: 1,
                      height: 38,
                      borderRadius: radius.m,
                      borderCurve: "continuous",
                      borderWidth: HAIR,
                      borderColor: cardBorder,
                      backgroundColor: c.fill,
                      paddingHorizontal: 10,
                      justifyContent: "center",
                    }}
                  >
                    <TextInput
                      value={textDraft}
                      onChangeText={setTextDraft}
                      onSubmitEditing={() => void sendTextInput(true)}
                      returnKeyType="send"
                      placeholder={t("liveBrowserTextPlaceholder")}
                      placeholderTextColor={c.ink3}
                      style={[type.note, { color: c.ink, paddingVertical: 0 }]}
                    />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("liveBrowserSendText")}
                    disabled={sendingInput || !textDraft}
                    onPress={() => void sendTextInput(true)}
                    style={({ pressed }) => ({
                      height: 38,
                      paddingHorizontal: 14,
                      borderRadius: radius.m,
                      borderCurve: "continuous",
                      backgroundColor: c.ink,
                      alignItems: "center",
                      justifyContent: "center",
                      flexDirection: "row",
                      gap: 5,
                      opacity: sendingInput || !textDraft ? 0.4 : pressed ? 0.78 : 1,
                    })}
                  >
                    <Icon name="send" size={14} color={c.onInk} />
                    <Text style={[type.note, { color: c.onInk, fontWeight: "600" }]}>{t("liveBrowserSendText")}</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>
        )}
      </View>
    </Sheet>
  );
}
