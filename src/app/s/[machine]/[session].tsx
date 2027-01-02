import * as Clipboard from "expo-clipboard";
import { feel } from "@/ui/feel";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, ScrollView, Text, View } from "react-native";

import { errorText, t } from "@/i18n";
import { takeOver } from "@/lib/handoff";
import { useStore, useStoreInSteps } from "@/lib/use-store";
import { formatConversationForCopy } from "@/machines/attachments";
import { remoteEntries } from "@/machines/entries";
import type { MachineLink } from "@/machines/link";
import type { RichMessage } from "@/machines/messages";
import { links, machines } from "@/machines/registry";
import { showEndpoint } from "@/machines/pairing";
import { RemoteConversation, errorCode } from "@/machines/remote-conversation";
import { checkRemoteSpeechAvailable, supportsRemoteSpeech, transcribeRemoteAudio } from "@/machines/speech";
import { needsUser, type Machine } from "@/machines/types";
import { resolvePromptTemplate } from "@/app/prompts";
import { makerOf } from "@/models/makers";
import { filterPromptTemplates } from "@/models/prompts";
import { promptTemplates } from "@/models/registry";
import { LAN_TEMPORARY_PROJECT, type LanModelCatalog, type LanThinking } from "@/racp";
import { space, type, useTheme } from "@/theme";
import { ChatSearchBar } from "@/ui/ChatSearchBar";
import { LiveBrowserSheet } from "@/ui/LiveBrowserSheet";
import { RemoteTerminalSheet } from "@/ui/RemoteTerminalSheet";
import { Choice, Composer, Dock, LINE, type ComposerHandle, type ComposerSuggestion } from "@/ui/Composer";
import { Button, Empty, GlassGroup, HAIR, InsetGroup, OlderSkeleton, Row, ThreadSkeleton } from "@/ui/controls";
import { Decision, canDecide } from "@/ui/Decision";
import { Icon } from "@/ui/Icon";
import { MediaProvider } from "@/ui/ImageViewer";
import { Levels, ModelSheet, levelName } from "@/ui/ModelSheet";
import { ScalePressable, Unveil } from "@/ui/motion";
import { Notice } from "@/ui/Notice";
import { troubleText } from "@/ui/Places";
import { ProjectPickerSheet } from "@/ui/ProjectPickerSheet";
import { QueueBar, pickDraftAttachment } from "@/ui/QueueBar";
import { QuickSwitchSheet, useOtherWaitingCount } from "@/ui/QuickSwitchSheet";
import { RenameSheet } from "@/ui/RenameSheet";
import { Bar, Body, Screen, useBarInset, useLeave, useWide } from "@/ui/Screen";
import { ServiceMark } from "@/ui/ServiceMark";
import { Confirm, Sheet } from "@/ui/Sheet";
import { toast } from "@/ui/toast";
import { Transcript, type TranscriptHandle } from "@/ui/Transcript";
import { findMatchingEntryIds } from "@/ui/transcript-search";
import { findTurnActivity, groupTranscriptEntries } from "@/ui/turn-activity";
import { TurnActivitySheet } from "@/ui/TurnActivitySheet";
import { UsageSheet } from "@/ui/UsageSheet";
import { WorkspaceSheet } from "@/ui/WorkspaceSheet";

const report = (error: unknown) => toast(errorText(errorCode(error)));

/** How the next answer is made: which model, and how hard it thinks. */
function Models({ talk, thinking, open, onClose }: { talk: RemoteConversation; thinking: LanThinking | null; open: boolean; onClose(): void }) {
  const [catalog, setCatalog] = useState<LanModelCatalog | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** The level just pressed shows at once; the computer confirms it a moment later. */
  const [asked, setAsked] = useState<string | null>(null);
  const settling = useRef<Promise<void> | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    talk.models().then((next) => { if (live) { setCatalog(next); setProblem(null); } }, (error) => { if (live) setProblem(errorText(errorCode(error))); });
    return () => { live = false; };
  }, [attempt, open, talk]);

  // One change at a time: each moves the revision the next one has to name.
  const chooseLevel = (level: string) => {
    setAsked(level);
    const work = (settling.current ?? Promise.resolve()).then(async () => {
      const revision = talk.state.get().view?.thinking?.revision;
      if (revision) await talk.selectThinking(level, revision).catch(report);
      if (settling.current !== work) return;
      settling.current = null;
      setAsked(null);
      // It pins the model too, so the list is read again.
      setAttempt((count) => count + 1);
    });
    settling.current = work;
  };
  const chooseModel = async ({ providerId, modelId }: { providerId: string; modelId: string }) => {
    onClose();
    try {
      const moved = settling.current;
      await moved;
      const { revision } = moved || !catalog ? await talk.models() : catalog;
      await talk.selectModel({ providerId, modelId, revision });
    } catch (error) {
      report(error);
    }
  };
  return (
    <ModelSheet
      open={open} onClose={onClose} options={catalog?.items ?? null} selected={catalog?.selected ?? null} problem={problem} onRetry={() => { setProblem(null); setAttempt((count) => count + 1); }} empty={t("err_MODEL_NOT_CONFIGURED")}
      onChoose={(option) => void chooseModel(option)}
    >
      {thinking ? <Levels levels={thinking.levels} value={asked ?? thinking.level} onChange={chooseLevel} /> : null}
    </ModelSheet>
  );
}

function Talk({ link, machine, sessionId }: { link: MachineLink; machine: Machine; sessionId: string }) {
  const { c } = useTheme();
  const router = useRouter();
  const leave = useLeave();
  const [talk] = useState(() => new RemoteConversation(link, sessionId));
  const top = useBarInset();
  const wide = useWide();
  const list = useRef<TranscriptHandle>(null);
  const composer = useRef<ComposerHandle>(null);
  const [foot, setFoot] = useState(LINE);
  const [sheet, setSheet] = useState<"more" | "rename" | "model" | "moveProject" | "switch" | "workspace" | "browser" | "terminal" | "remove" | null>(null);
  const [usageMessage, setUsageMessage] = useState<RichMessage | null>(null);
  const [activityId, setActivityId] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findIdx, setFindIdx] = useState(0);
  const commandsCacheRef = useRef<Array<{ name: string; title: string; description?: string; kind: string }> | null>(null);
  const subagentsCacheRef = useRef<Array<{ name: string; description?: string }> | null>(null);
  const pendingResendRef = useRef<
    | { kind: "edit"; messageId: string; text: string; done(confirmed: boolean): void }
    | { kind: "regenerate"; messageId: string }
    | null
  >(null);
  const [resendConfirmOpen, setResendConfirmOpen] = useState(false);
  const [remoteSpeechReady, setRemoteSpeechReady] = useState(false);
  const localPrompts = useStore(promptTemplates);
  const otherWaiting = useOtherWaitingCount(machine.id, sessionId);
  useEffect(() => {
    const first = takeOver(sessionId);
    const leave = talk.open();
    if (first) void talk.send(first);
    return leave;
  }, [sessionId, talk]);
  const state = useStoreInSteps(talk.state);
  const { status, sessions } = useStore(link.state);
  const entries = useMemo(() => remoteEntries(state), [state]);
  const displayEntries = useMemo(() => groupTranscriptEntries(entries), [entries]);
  const findMatches = useMemo(() => (finding ? findMatchingEntryIds(displayEntries, findQuery) : []), [displayEntries, findQuery, finding]);
  const safeFindIdx = findMatches.length ? Math.min(findIdx, findMatches.length - 1) : 0;
  const highlightedId = finding && findMatches.length ? findMatches[safeFindIdx]! : null;
  useEffect(() => {
    if (highlightedId) list.current?.scrollToEntry(highlightedId);
  }, [highlightedId]);
  const activeActivity = useMemo(() => (activityId ? findTurnActivity(entries, activityId) : null), [activityId, entries]);
  const { view, phase } = state;
  const session = view?.session;
  /** The list knows its name before the conversation itself has arrived. */
  const known = session ?? sessions.find(({ id }) => id === sessionId);
  const online = status === "online";
  const close = () => setSheet(null);
  const organize = (change: Parameters<RemoteConversation["organize"]>[0]) => talk.organize(change).catch(report);
  const canDelete = online && link.supports("session/delete");
  const canMoveProject = online && link.supports("session/moveProject");
  const canFork = online && link.supports("session/fork");
  const canCompact = online && link.supports("session/compact");
  const canEditMessages = online && link.supports("session/deleteMessage");
  const canReorderQueue = online && link.supports("turn/reorder");
  const canPrioritizeQueue = online && link.supports("turn/prioritize");
  const canSteer = online && link.supports("turn/steer");
  const canAttach = online && link.supports("attachment/create") && link.supports("attachment/append") && link.supports("attachment/complete");
  const canDeriveTitle = online && link.supports("session/deriveTitle");
  const canStopSubagent = online && link.supports("subagentRun/stop");
  const canUsageCost = online && link.supports("session/usageCost");
  const canLiveBrowser = online && link.supports("browser/getPages") && link.supports("browser/getFrame");
  const canTerminal = online && link.supports("terminal/open");
  const canRemoteSpeech = online && supportsRemoteSpeech(link);

  useEffect(() => {
    if (!canRemoteSpeech) {
      setRemoteSpeechReady(false);
      return;
    }
    let alive = true;
    void checkRemoteSpeechAvailable(link).then((available) => {
      if (alive) setRemoteSpeechReady(available);
    });
    return () => { alive = false; };
  }, [canRemoteSpeech, link]);

  const remoteTranscribe = useMemo(
    () => (remoteSpeechReady && online
      ? (recording: Parameters<typeof transcribeRemoteAudio>[2], language?: string) =>
          transcribeRemoteAudio(link, sessionId, recording, language)
      : undefined),
    [link, online, remoteSpeechReady, sessionId],
  );
  const sessionNote = [machine.name, known ? known.projectLabel ?? t("temporary") : ""].filter(Boolean).join(" · ");

  const archiveOrRestore = () => {
    if (!session) return;
    const next = !session.archived;
    close();
    void talk.organize({ archived: next }).then(() => {
      if (next) {
        if (!wide) leave();
        toast(t("archivedToast"), {
          action: {
            label: t("undo"),
            onPress: () => {
              void link.call("session/conversation", { sessionId })
                .then(({ session: latest }) => link.organizeSession(latest.id, latest.revision, { archived: false }))
                .then(() => toast(t("restoredToast")))
                .catch(report);
            },
          },
        });
      } else {
        toast(t("restoredToast"));
      }
    }, report);
  };

  const removeSession = () => {
    void talk.delete().then(() => {
      if (wide) router.replace("/");
      else leave();
      toast(t("deletedToast"));
    }, report);
  };

  const openNewInSamePlace = () => {
    const project = session?.projectId ?? LAN_TEMPORARY_PROJECT;
    router.push(`/new?on=${encodeURIComponent(machine.id)}&project=${encodeURIComponent(project)}`);
  };

  const forkCurrent = (throughMessageId?: string) => {
    close();
    feel.select();
    const title = throughMessageId ? t("branchTitle", { title: session?.title || t("untitled") }) : undefined;
    void talk.fork(throughMessageId ? { ...(title ? { title } : {}), throughMessageId } : undefined).then((nextId) => {
      toast(t("forkedToast"));
      router.replace(`/s/${encodeURIComponent(machine.id)}/${encodeURIComponent(nextId)}`);
    }, report);
  };

  const requestEditMessage = (messageId: string, text: string): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      if (pendingResendRef.current?.kind === "edit") pendingResendRef.current.done(false);
      pendingResendRef.current = { kind: "edit", messageId, text, done: resolve };
      setResendConfirmOpen(true);
    });

  const requestRegenerate = (messageId: string) => {
    if (pendingResendRef.current?.kind === "edit") pendingResendRef.current.done(false);
    pendingResendRef.current = { kind: "regenerate", messageId };
    setResendConfirmOpen(true);
  };

  const closeResendConfirm = () => {
    const current = pendingResendRef.current;
    setResendConfirmOpen(false);
    queueMicrotask(() => {
      if (pendingResendRef.current === current) {
        pendingResendRef.current = null;
        if (current?.kind === "edit") current.done(false);
      }
    });
  };

  const confirmResend = () => {
    const current = pendingResendRef.current;
    pendingResendRef.current = null;
    if (!current) return;
    feel.tap();
    list.current?.latest();
    if (current.kind === "edit") {
      void talk.editMessage(current.messageId, current.text).then(
        (ok) => current.done(ok),
        (error) => { report(error); current.done(false); },
      );
    } else {
      void talk.regenerate(current.messageId).catch(report);
    }
  };

  const handleDeleteMessage = (messageId: string) => {
    feel.select();
    void talk.deleteMessage(messageId).then((deleted) => {
      if (deleted) toast(t("deletedToast"));
    }, report);
  };

  const handleStop = () => {
    void talk.stop().then((res) => {
      if (res) {
        composer.current?.setText(res.retractedText);
        toast(t("retractedToast"));
      }
    }, report);
  };

  const copyWholeConversation = async () => {
    close();
    const formatted = formatConversationForCopy(
      state.messages,
      { user: t("roleUser"), assistant: t("roleAssistant") },
    );
    if (!formatted) return;
    await Clipboard.setStringAsync(formatted);
    toast(t("conversationCopied"));
  };

  const deriveTitle = () => {
    close();
    feel.select();
    void talk.deriveTitle().then(() => {
      toast(t("derivedTitleToast"));
      void talk.refresh();
    }, report);
  };

  const remoteSuggestions = useCallback(async (trigger: "/" | "@", query: string): Promise<ComposerSuggestion[]> => {
    if (!online) return [];
    const needle = query.trim().toLowerCase();
    if (trigger === "/") {
      const cmdItems: ComposerSuggestion[] = [];
      if (link.supports("composer/commands")) {
        if (!commandsCacheRef.current) {
          const res = await link.call("composer/commands", { sessionId }).catch(() => null);
          commandsCacheRef.current = res?.commands ?? [];
        }
        for (const cmd of commandsCacheRef.current) {
          if (!needle || cmd.name.toLowerCase().includes(needle) || (cmd.description ?? "").toLowerCase().includes(needle)) {
            cmdItems.push({
              id: `cmd:${cmd.name}`,
              label: `/${cmd.name}`,
              ...(cmd.description ? { description: cmd.description } : {}),
              insertText: `/${cmd.name} `,
              icon: cmd.kind === "skill" ? ("sparkles" as const) : ("terminal" as const),
            });
          }
        }
      }
      const resolvedPrompts = localPrompts.map((p) => {
        const { title, body } = resolvePromptTemplate(p);
        return { ...p, title, body };
      });
      const promptItems: ComposerSuggestion[] = filterPromptTemplates(resolvedPrompts, query).map((p) => ({
        id: `prompt:${p.id}`,
        label: `/${p.shortcut}`,
        description: p.title,
        insertText: p.body,
        icon: "zap" as const,
      }));
      return [...cmdItems, ...promptItems];
    }
    const items: ComposerSuggestion[] = [];
    if (link.supports("subagent/list")) {
      if (!subagentsCacheRef.current) {
        const res = await link.call("subagent/list", {}).catch(() => null);
        const listRaw = (res as { subagents?: Array<{ name?: string; description?: string; enabled?: boolean }> } | null)?.subagents ?? [];
        subagentsCacheRef.current = listRaw
          .filter((a) => a.name && a.enabled !== false)
          .map((a) => ({ name: a.name!, ...(a.description ? { description: a.description } : {}) }));
      }
      for (const ag of subagentsCacheRef.current) {
        if (!needle || ag.name.toLowerCase().includes(needle)) {
          items.push({
            id: `agent:${ag.name}`,
            label: `@${ag.name}`,
            ...(ag.description ? { description: ag.description } : {}),
            insertText: `@${ag.name} `,
            icon: "agent",
          });
        }
      }
    }
    if (link.supports("workspace/search") && needle) {
      const res = await link.call("workspace/search", { sessionId, query: needle }).catch(() => null);
      for (const entry of (res?.entries ?? []).slice(0, 6)) {
        const path = (entry as { path?: string }).path;
        if (path) {
          items.push({
            id: `file:${path}`,
            label: `@${path}`,
            insertText: `@${path} `,
            icon: "file",
          });
        }
      }
    }
    return items;
  }, [link, localPrompts, online, sessionId]);

  const compactCurrent = () => {
    close();
    feel.select();
    void talk.compact().then((accepted) => {
      if (accepted) toast(t("compactStartedToast"));
    }, report);
  };

  const reconnectNow = () => {
    feel.select();
    link.wake();
    toast(t("reconnectingToast"));
  };

  const closed = !session ? null
    : session.readOnly ? { icon: "desktop" as const, text: t("readOnly") }
      : session.projectArchived ? { icon: "archive" as const, text: t("archivedProject") }
        : session.archived ? { icon: "archive" as const, text: t("archivedNotice"), action: t("restore"), onAction: () => void organize({ archived: false }) } : null;
  const busy = Boolean(view?.activeTurnId ?? view?.waiting) || Boolean(view?.queue.length);
  const decision = view && !closed && canDecide(view) ? <Decision view={view} talk={talk} online={online} /> : null;
  const thinking = view?.thinking && view.thinking.levels.length > 1 ? view.thinking : null;
  const model = view?.modelLabel ?? t("defaultModel");
  const maker = makerOf(model);
  const more = { name: "more" as const, label: t("more"), disabled: !online, onPress: () => setSheet("more") };

  const repair = status === "refused" || status === "identity"
    ? { action: t("pairAgain"), onAction: () => router.push("/pair") }
    : status === "offline"
      ? { action: t("reconnect"), onAction: reconnectNow }
      : null;
  const empty = phase === "loading" && !entries.length;
  const [waited] = useState(empty);
  const primaryEndpoint = machine.endpoints[0] ? showEndpoint(machine.endpoints[0]) : "";
  const extraEndpoints = Math.max(0, machine.endpoints.length - 1);
  const body = phase === "gone" ? <View style={{ flex: 1, paddingTop: top }}><Empty text={t("gone")} /></View> : empty && !online && status !== "connecting" ? (
    <View style={{ flex: 1, justifyContent: "center", paddingTop: top, paddingBottom: space.xxl * 2 }}>
      <Empty
        icon={needsUser(status) ? "warning" : "unplug"}
        text={troubleText(status, machine.name)}
        {...(status === "offline" ? { note: t("offlineHint") } : {})}
        meta={status === "offline" && primaryEndpoint ? (
          <ScalePressable
            scaleTo={0.97}
            accessibilityRole="button"
            onPress={() => { feel.select(); router.push(`/machine/${encodeURIComponent(machine.id)}?address=1`); }}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 999,
              backgroundColor: c.fill,
              borderWidth: HAIR,
              borderColor: c.line,
              opacity: pressed ? 0.65 : 1,
            })}
          >
            <Text numberOfLines={1} ellipsizeMode="middle" style={[type.codeSmall, { color: c.ink2, maxWidth: 210 }]}>
              {primaryEndpoint}
            </Text>
            {extraEndpoints > 0 ? <Text style={[type.count, { color: c.ink3 }]}>{`+${extraEndpoints}`}</Text> : null}
            <Icon name="next" size={12} color={c.ink3} />
          </ScalePressable>
        ) : undefined}
        action={status === "offline" ? (
          <View style={{ width: "100%", gap: 10 }}>
            <Button compact kind="primary" icon="retry" label={t("reconnect")} onPress={reconnectNow} style={{ width: "100%" }} />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Button compact label={t("changeAddress")} onPress={() => router.push(`/machine/${encodeURIComponent(machine.id)}?address=1`)} style={{ flex: 1 }} />
              <Button compact label={t("systemSettings")} onPress={() => void Linking.openSettings()} style={{ flex: 1 }} />
            </View>
          </View>
        ) : repair ? <Button compact kind="primary" label={repair.action} onPress={repair.onAction} style={{ width: "100%" }} /> : null}
      />
    </View>
  ) : (
    <Body>
      {empty
        ? <ThreadSkeleton bottom={foot} />
        : (
          <Unveil after={waited} style={{ flex: 1 }}>
          <MediaProvider caller={link} scope={machine.id} sessionId={sessionId} projectId={known?.projectId ?? null}>
            <Transcript
              ref={list}
              entries={entries}
              busy={busy}
              top={top + (finding ? 58 : 0)}
              bottom={foot}
              highlightEntryId={highlightedId}
              onOlder={state.hasOlder ? () => void talk.loadOlder() : undefined}
              footer={state.hasOlder ? <OlderSkeleton /> : null}
              onRetry={(id) => void talk.retry(id)}
              onDiscard={(id) => talk.discard(id)}
              onEditMessage={!closed && canEditMessages && view ? requestEditMessage : undefined}
              onDeleteMessage={!closed && canEditMessages && view ? handleDeleteMessage : undefined}
              onRegenerateMessage={!closed && canEditMessages && view ? requestRegenerate : undefined}
              onForkMessage={canFork && view ? (messageId) => forkCurrent(messageId) : undefined}
              onOpenReview={online ? () => setSheet("workspace") : undefined}
              onInspectUsage={(msg) => setUsageMessage(msg)}
              onInspectActivity={(group) => setActivityId(group.id)}
            />
          </MediaProvider>
          <ChatSearchBar
            open={finding}
            top={top}
            query={findQuery}
            matchCount={findMatches.length}
            matchIndex={safeFindIdx}
            onChangeQuery={(next) => { setFindQuery(next); setFindIdx(0); }}
            onPrev={() => setFindIdx((i) => (findMatches.length ? (i - 1 + findMatches.length) % findMatches.length : 0))}
            onNext={() => setFindIdx((i) => (findMatches.length ? (i + 1) % findMatches.length : 0))}
            onClose={() => { setFinding(false); setFindQuery(""); setFindIdx(0); }}
          />
          </Unveil>
        )}
      <Dock dense={decision !== null} onSize={setFoot}>
        {state.offlineCache && !online ? <Notice icon="clock" text={t("offlineCachedNotice")} /> : null}
        {online ? null : <Notice icon={status === "connecting" ? "retry" : needsUser(status) ? "warning" : "unplug"} text={troubleText(status, machine.name)} {...repair} />}
        {view?.queue.length ? (
          <QueueBar
            items={view.queue}
            canReorder={canReorderQueue}
            canPrioritize={canPrioritizeQueue}
            onMove={(id, dir) => void talk.reorderQueued(id, dir).catch(report)}
            onPrioritize={(id) => void talk.prioritizeQueued(id).catch(report)}
            onEdit={(id) => void talk.editQueued(id).then((text) => { if (text !== null) composer.current?.setText(text); }, report)}
            onCancel={(id) => void talk.cancelQueued(id).catch(report)}
          />
        ) : null}
        {view?.waiting && !decision && !closed ? <Notice icon="lock" text={t("needApprover")} /> : null}
        {closed ? <Notice {...closed} /> : decision ?? (
          <Composer
            ref={composer}
            id={sessionId}
            expanded={sheet === "model"}
            placeholder={view?.activeTurnId ? t("steerPlaceholder") : t("message")}
            disabled={!online || !view}
            onSend={(text, atts) => { list.current?.latest(); void talk.send(text, atts ? { attachments: atts } : undefined); }}
            onSteer={view?.activeTurnId && canSteer ? (text, atts) => { void talk.steer(text, atts ? { attachments: atts } : undefined).catch(report); } : undefined}
            onStop={view?.activeTurnId && online ? handleStop : undefined}
            onAttach={canAttach ? pickDraftAttachment : undefined}
            onTranscribe={remoteTranscribe}
            suggestions={online ? remoteSuggestions : undefined}
          >
            {(short) => (
              <>
                {view?.canSelectModel ? (
                  <Choice short={short} mark={maker ? <ServiceMark id={maker} size={15} color={c.ink2} /> : null} name={t("model")} label={model} {...(thinking && thinking.level !== "off" ? { badge: levelName(thinking.level) } : {})} disabled={busy || !online} onPress={() => setSheet("model")} />
                ) : view?.modelLabel ? (
                  <Choice short={short} readOnly mark={maker ? <ServiceMark id={maker} size={15} color={c.ink2} /> : null} name={t("model")} label={view.modelLabel} />
                ) : null}
                {online && session ? (
                  <ScalePressable
                    scaleTo={0.9}
                    accessibilityRole="button"
                    accessibilityLabel={t("workspaceTitle")}
                    onPress={() => { feel.select(); setSheet("workspace"); }}
                    hitSlop={{ top: 6, bottom: 6 }}
                    style={({ pressed }) => ({
                      width: 34,
                      height: 34,
                      borderRadius: 17,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: c.fill,
                      opacity: pressed ? 0.78 : 1,
                    })}
                  >
                    <Icon name="sliders" size={15} color={c.ink2} />
                  </ScalePressable>
                ) : null}
              </>
            )}
          </Composer>
        )}
      </Dock>
    </Body>
  );

  return (
    <View style={{ flex: 1 }}>
      <Screen bar={(
        <Bar
          title={known?.title || (known ? t("untitled") : "")}
          note={sessionNote}
          titleChevron={!wide}
          titleAlert={!wide && otherWaiting > 0}
          onTitlePress={!wide ? () => setSheet("switch") : session && online ? () => setSheet("more") : undefined}
          {...(wide ? { leave: null } : {})}
          right={session ? <GlassGroup controls={wide ? [more] : [{ name: "compose", label: t("newTitle"), onPress: openNewInSamePlace }, more]} /> : null}
        />
      )}>{body}</Screen>
      <Models talk={talk} thinking={thinking} open={sheet === "model"} onClose={close} />
      {!wide ? (
        <QuickSwitchSheet
          open={sheet === "switch"}
          currentMachineId={machine.id}
          currentSessionId={sessionId}
          onClose={close}
          onNew={openNewInSamePlace}
        />
      ) : null}
      {session ? (
        <>
          <Sheet open={sheet === "more"} docked centered title={session.title || t("untitled")} note={sessionNote} onClose={close}>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: space.xs, paddingBottom: space.s, gap: space.m }}>
              <InsetGroup>
                <Row icon="search" title={t("findInChat")} onPress={() => { close(); setFinding(true); }} />
                <Row icon="sliders" more title={t("workspaceTitle")} onPress={() => setSheet("workspace")} />
                {canTerminal ? <Row icon="terminal" more title={t("remoteTerminalTitle")} note={t("remoteTerminalNote")} onPress={() => setSheet("terminal")} /> : null}
                {canLiveBrowser ? <Row icon="globe" more title={t("liveBrowserTitle")} note={t("liveBrowserNote")} onPress={() => setSheet("browser")} /> : null}
                <Row icon="copy" title={t("copyConversation")} last={!canFork && !(canCompact && !closed && !busy)} onPress={() => void copyWholeConversation()} />
                {canFork ? <Row icon="branch" title={t("forkSession")} last={!(canCompact && !closed && !busy)} onPress={() => forkCurrent()} /> : null}
                {canCompact && !closed && !busy ? <Row last icon="compact" title={t("compactContext")} onPress={compactCurrent} /> : null}
              </InsetGroup>

              <InsetGroup>
                <Row icon="rename" title={t("rename")} onPress={() => setSheet("rename")} />
                {canDeriveTitle && !closed ? <Row icon="sparkles" title={t("deriveTitle")} onPress={deriveTitle} /> : null}
                <Row icon={session.pinned ? "unpin" : "pin"} title={t(session.pinned ? "unpin" : "pin")} onPress={() => { close(); const next = !session.pinned; void talk.organize({ pinned: next }).then(() => toast(t(next ? "pinnedToast" : "unpinnedToast")), report); }} />
                {canMoveProject && !closed ? <Row icon="folderMove" more title={t("moveProject")} onPress={() => setSheet("moveProject")} /> : null}
                <Row last icon={session.archived ? "restore" : "archive"} title={t(session.archived ? "restore" : "archive")} onPress={archiveOrRestore} />
              </InsetGroup>

              {canDelete ? (
                <InsetGroup>
                  <Row last danger icon="remove" title={t("deleteChat")} onPress={() => setSheet("remove")} />
                </InsetGroup>
              ) : null}
            </ScrollView>
          </Sheet>
          <WorkspaceSheet
            open={sheet === "workspace"}
            link={link}
            machineId={machine.id}
            machineName={machine.name}
            sessionId={sessionId}
            onOpenTerminal={canTerminal ? () => setSheet("terminal") : undefined}
            onClose={close}
          />
          <RemoteTerminalSheet
            open={sheet === "terminal"}
            link={link}
            sessionId={sessionId}
            machineName={machine.name}
            onClose={close}
          />
          <LiveBrowserSheet
            open={sheet === "browser"}
            link={link}
            sessionId={sessionId}
            onClose={close}
          />
          <ProjectPickerSheet
            open={sheet === "moveProject"}
            title={t("moveProject")}
            link={link}
            currentProjectId={session.projectId ?? null}
            onClose={close}
            onPick={(projectId, label) => void talk.moveProject(projectId, projectId ? label : null).then(() => toast(t("movedProjectToast", { name: label })), report)}
          />
          <Confirm open={sheet === "remove"} title={t("deleteChat")} text={t("deleteChatConfirm")} action={t("deleteIt")} onClose={close} onConfirm={removeSession} />
          <Confirm open={resendConfirmOpen} title={t("resendConfirmTitle")} text={t("resendConfirmBody")} action={t("resendConfirmAction")} onClose={closeResendConfirm} onConfirm={confirmResend} />
          <UsageSheet message={usageMessage} onClose={() => setUsageMessage(null)} loadSessionCost={canUsageCost ? () => talk.usageCost() : undefined} />
          <RenameSheet open={sheet === "rename"} value={session.title} onClose={close} onSave={(name) => void talk.organize({ name }).then(() => toast(t("renamedToast")), report)} />
        </>
      ) : null}
      <TurnActivitySheet
        activity={activeActivity}
        onClose={() => setActivityId(null)}
        onStopSubagent={canStopSubagent ? () => void talk.stopSubagent().then(() => toast(t("subagentStoppedToast")), report) : undefined}
      />
    </View>
  );
}

export default function RemoteScreen() {
  const { machine: machineId, session: sessionId } = useLocalSearchParams<{ machine: string; session: string }>();
  const link = useStore(links).get(machineId);
  const machine = useStore(machines).find(({ id }) => id === machineId);
  if (!link || !machine) return <Gone />;
  // On a new link the conversation starts over.
  return <Talk key={`${sessionId}/${link.serial}`} link={link} machine={machine} sessionId={sessionId} />;
}

function Gone() {
  const top = useBarInset();
  return <Screen bar={<Bar title="" />}><View style={{ paddingTop: top }}><Empty text={t("gone")} /></View></Screen>;
}
