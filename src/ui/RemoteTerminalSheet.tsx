import { feel } from "./feel";
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { errorText, t } from "@/i18n";
import { appendTerminalOutput, stripAnsi } from "@/lib/ansi";
import { pushCommandHistory, stepCommandHistory } from "@/lib/terminal-history";
import type { MachineLink } from "@/machines/link";
import { errorCode } from "@/machines/remote-conversation";
import { mono, radius, space, type, useTheme } from "@/theme";

import { AiuoLoader } from "./AiuoLoader";
import { Button, HAIR, IconButton } from "./controls";
import { Icon } from "./Icon";
import { CopyButton } from "./Markdown";
import { ScalePressable } from "./motion";
import { Sheet } from "./Sheet";
import { toast } from "./toast";

const QUICK_KEYS: ReadonlyArray<{ label: string; seq: string }> = [
  { label: "Ctrl+C", seq: "\x03" },
  { label: "Tab", seq: "\t" },
  { label: "↑", seq: "\x1b[A" },
  { label: "↓", seq: "\x1b[B" },
  { label: "Esc", seq: "\x1b" },
];

const QUICK_COMMANDS: readonly string[] = ["git status", "git diff --stat", "ls -la", "pwd"];

/**
 * Interactive remote PTY terminal sheet (`terminal/open`, `terminal/input`, `terminal/close`,
 * plus live `terminal.output` / `terminal.changed` events via `link.listen`).
 */
export function RemoteTerminalSheet({
  open,
  link,
  sessionId,
  machineName,
  onClose,
}: {
  open: boolean;
  link: MachineLink;
  sessionId: string;
  machineName: string;
  onClose(): void;
}) {
  const { c, dark } = useTheme();
  const cardBorder = dark ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.08)";
  const [terminalId, setTerminalId] = useState<string | null>(null);
  const [output, setOutput] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [exited, setExited] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [historyCursor, setHistoryCursor] = useState(-1);

  const terminalIdRef = useRef<string | null>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const canInput = link.supports("terminal/input");
  const canClose = link.supports("terminal/close");

  const connect = useCallback(async (forceFresh = false) => {
    setConnecting(true);
    setExited(false);
    try {
      const reuseId = !forceFresh ? terminalIdRef.current : null;
      const res = await link.call("terminal/open", {
        sessionId,
        cols: 80,
        rows: 24,
        ...(reuseId ? { terminalId: reuseId } : {}),
      });
      terminalIdRef.current = res.terminalId;
      setTerminalId(res.terminalId);
      setOutput(stripAnsi(res.replay ?? ""));
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setConnecting(false);
    }
  }, [link, sessionId]);

  useEffect(() => {
    if (!open) return;
    void connect(false);
    const stop = link.listen(sessionId, (event) => {
      if (!event) return;
      const payload = (event.payload ?? {}) as { terminalId?: string; data?: string; chunk?: string; text?: string; state?: string; closed?: boolean };
      if (payload.terminalId && terminalIdRef.current && payload.terminalId !== terminalIdRef.current) return;
      if (event.kind === "terminal.output") {
        const piece = payload.data ?? payload.chunk ?? payload.text ?? "";
        if (piece) setOutput((prev) => appendTerminalOutput(prev, piece));
      } else if (event.kind === "terminal.changed") {
        if (payload.closed || payload.state === "closed" || payload.state === "exited") {
          setExited(true);
        }
      }
    });
    return stop;
  }, [connect, link, open, sessionId]);

  const sendData = async (data: string) => {
    const id = terminalIdRef.current;
    if (!id || !canInput || !data) return;
    setSending(true);
    try {
      await link.call("terminal/input", { terminalId: id, data });
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setSending(false);
    }
  };

  const submitCommand = async (explicit?: string) => {
    const line = explicit !== undefined ? explicit : draft;
    if (explicit === undefined) setDraft("");
    setHistory((prev) => pushCommandHistory(prev, line));
    setHistoryCursor(-1);
    await sendData(`${line}\r`);
  };

  const recallHistory = (dir: "prev" | "next") => {
    if (!history.length) return;
    feel.select();
    const res = stepCommandHistory(history, historyCursor, dir);
    setHistoryCursor(res.cursor);
    setDraft(res.value);
  };

  const endSession = async () => {
    const id = terminalIdRef.current;
    if (!id || !canClose) return;
    feel.warn();
    try {
      await link.call("terminal/close", { terminalId: id });
      terminalIdRef.current = null;
      setTerminalId(null);
      setExited(true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const consoleBg = dark ? "#0D0E10" : "#15171A";
  const consoleInk = "#E8EAED";
  const consoleMuted = "#8A9099";

  return (
    <Sheet
      open={open}
      docked
      centered
      tall
      keepKeyboard
      title={t("remoteTerminalTitle")}
      note={machineName}
      onClose={onClose}
    >
      <View style={{ flex: 1, paddingHorizontal: space.l, gap: space.s }}>
        {/* Console toolbar */}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.s }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <IconButton
              name="retry"
              label={t("remoteTerminalReconnect")}
              size={15}
              box={34}
              onPress={() => { feel.select(); void connect(exited); }}
            />
            {output ? <CopyButton text={output} size={15} box={34} /> : null}
            <IconButton
              name="remove"
              label={t("clear")}
              size={15}
              box={34}
              onPress={() => { feel.select(); setOutput(""); toast(t("remoteTerminalCleared")); }}
            />
          </View>
          {exited ? (
            <Button compact kind="primary" icon="retry" label={t("remoteTerminalReconnect")} onPress={() => void connect(true)} />
          ) : terminalId && canClose ? (
            <Button compact kind="danger" label={t("remoteTerminalEnd")} onPress={() => void endSession()} />
          ) : null}
        </View>

        {/* Monospace terminal viewport */}
        <View
          style={{
            flex: 1,
            borderRadius: 14,
            borderCurve: "continuous",
            borderWidth: HAIR,
            borderColor: cardBorder,
            backgroundColor: consoleBg,
            overflow: "hidden",
          }}
        >
          <ScrollView
            ref={scrollRef}
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: space.m, flexGrow: 1 }}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
          >
            {connecting && !output ? (
              <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: space.s }}>
                <AiuoLoader size={26} glow />
                <Text style={[type.codeSmall, { color: consoleMuted }]}>{t("remoteTerminalConnecting")}</Text>
              </View>
            ) : (
              <Text selectable style={[type.codeSmall, { color: consoleInk, fontFamily: mono, lineHeight: 19 }]}>
                {output || "$ "}
              </Text>
            )}
            {exited ? (
              <Text style={[type.caption, { color: c.danger, marginTop: space.m }]}>{t("remoteTerminalExited")}</Text>
            ) : null}
          </ScrollView>
        </View>

        {/* Quick terminal keys + command input */}
        {canInput && !exited ? (
          <View style={{ gap: 6 }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6 }}>
              {QUICK_KEYS.map((key) => (
                <ScalePressable
                  key={key.label}
                  scaleTo={0.94}
                  disabled={!terminalId || sending}
                  onPress={() => { feel.tap(); void sendData(key.seq); }}
                  style={{
                    height: 30,
                    paddingHorizontal: 11,
                    borderRadius: radius.s,
                    borderWidth: HAIR,
                    borderColor: cardBorder,
                    backgroundColor: c.fill,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={[type.codeSmall, { color: c.ink2, fontWeight: "600", fontFamily: mono }]}>{key.label}</Text>
                </ScalePressable>
              ))}
              {QUICK_COMMANDS.map((cmd) => (
                <ScalePressable
                  key={cmd}
                  scaleTo={0.95}
                  disabled={!terminalId || sending}
                  onPress={() => { feel.tap(); void submitCommand(cmd); }}
                  style={{
                    height: 30,
                    paddingHorizontal: 10,
                    borderRadius: radius.s,
                    borderWidth: HAIR,
                    borderColor: cardBorder,
                    backgroundColor: c.surface,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={[type.codeSmall, { color: c.ink, fontFamily: mono }]}>{cmd}</Text>
                </ScalePressable>
              ))}
            </ScrollView>

            <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
              {history.length > 0 ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                  <IconButton name="up" label={t("terminalPrevCmd")} size={14} box={32} onPress={() => recallHistory("prev")} />
                  <IconButton name="down" label={t("terminalNextCmd")} size={14} box={32} disabled={historyCursor < 0} onPress={() => recallHistory("next")} />
                </View>
              ) : null}
              <View
                style={{
                  flex: 1,
                  height: 40,
                  borderRadius: radius.m,
                  borderCurve: "continuous",
                  borderWidth: HAIR,
                  borderColor: cardBorder,
                  backgroundColor: c.fill,
                  paddingHorizontal: 11,
                  justifyContent: "center",
                }}
              >
                <TextInput
                  value={draft}
                  onChangeText={(next) => { setDraft(next); setHistoryCursor(-1); }}
                  onSubmitEditing={() => void submitCommand()}
                  editable={Boolean(terminalId) && !sending}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="send"
                  placeholder={t("remoteTerminalPlaceholder")}
                  placeholderTextColor={c.ink3}
                  style={[type.codeSmall, { color: c.ink, fontFamily: mono, paddingVertical: 0 }]}
                />
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("send")}
                disabled={!terminalId || sending}
                onPress={() => void submitCommand()}
                style={({ pressed }) => ({
                  width: 40,
                  height: 40,
                  borderRadius: radius.m,
                  borderCurve: "continuous",
                  backgroundColor: c.ink,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: !terminalId || sending ? 0.4 : pressed ? 0.78 : 1,
                })}
              >
                <Icon name="send" size={16} color={c.onInk} />
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}
