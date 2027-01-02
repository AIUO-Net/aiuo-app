import * as Clipboard from "expo-clipboard";
import { feel } from "@/ui/feel";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";

import { errorText, t } from "@/i18n";
import { newId } from "@/lib/id";
import { useStore, useStoreInSteps } from "@/lib/use-store";
import { formatConversationForCopy, type DraftAttachment } from "@/machines/attachments";
import { withCopy } from "@/machines/entries";
import type { RichAttachment, RichMessage } from "@/machines/messages";
import { layoutTranscript } from "@/machines/transcript";
import type { LocalConversation, LocalState } from "@/models/local-conversation";
import { makerOf } from "@/models/makers";
import { formatTokenCount } from "@/models/models-dev";
import { resolvePromptTemplate } from "@/app/prompts";
import { filterPromptTemplates } from "@/models/prompts";
import {
  archiveChat,
  defaultApprovalPolicy,
  ensureModelsDevCatalog,
  exportLocalChatJson,
  exportLocalChatMarkdown,
  forkChat,
  lookupModelMeta,
  modelsDevStatus,
  openChat,
  phoneModels,
  pinChat,
  promptTemplates,
  providers,
  rememberModel,
  removeChat,
  renameChat,
  skills,
  workspaceFiles,
} from "@/models/registry";
import type { ApprovalPolicy, ChatAttachment, ChatMessage } from "@/models/types";
import { space, type, useTheme } from "@/theme";
import { ChatSearchBar } from "@/ui/ChatSearchBar";
import { Choice, Composer, Dock, LINE, type ComposerHandle, type ComposerSuggestion } from "@/ui/Composer";
import { Button, Empty, Field, GlassGroup, HAIR, InsetGroup, OlderSkeleton, Row, Segmented } from "@/ui/controls";
import { MediaProvider } from "@/ui/ImageViewer";
import { LocalDecision } from "@/ui/LocalDecision";
import { ModelSheet } from "@/ui/ModelSheet";
import { Notice } from "@/ui/Notice";
import { QueueBar, pickDraftAttachment } from "@/ui/QueueBar";
import { QuickSwitchSheet, useOtherWaitingCount } from "@/ui/QuickSwitchSheet";
import { RenameSheet } from "@/ui/RenameSheet";
import { Bar, Body, Screen, useBarInset, useLeave, useWide } from "@/ui/Screen";
import { ServiceMark } from "@/ui/ServiceMark";
import { Confirm, Sheet } from "@/ui/Sheet";
import { toast } from "@/ui/toast";
import { Transcript, type Entry, type TranscriptHandle } from "@/ui/Transcript";
import { findMatchingEntryIds } from "@/ui/transcript-search";
import { findTurnActivity, groupTranscriptEntries } from "@/ui/turn-activity";
import { TurnActivitySheet } from "@/ui/TurnActivitySheet";
import { UsageSheet } from "@/ui/UsageSheet";
import { PHONE } from "@/ui/use-places";

const POLICIES: readonly ApprovalPolicy[] = ["ask", "tiered", "auto"];

function toChatAttachments(atts?: readonly DraftAttachment[]): ChatAttachment[] | undefined {
  if (!atts?.length) return undefined;
  return atts.map((att) => ({
    kind: att.kind,
    name: att.name,
    mimeType: att.mimeType,
    size: att.size,
    ...(att.kind === "image" && att.base64 ? { data: att.base64 } : att.textContent !== undefined ? { data: att.textContent } : {}),
    ...(att.ref ? { ref: att.ref } : {}),
  }));
}

function fromChatAttachments(atts?: readonly ChatAttachment[]): DraftAttachment[] | undefined {
  if (!atts?.length) return undefined;
  return atts.map((att) => ({
    id: newId(),
    kind: att.kind,
    name: att.name,
    mimeType: att.mimeType ?? (att.kind === "image" ? "image/jpeg" : "application/octet-stream"),
    size: att.size ?? 0,
    ...(att.kind === "image" && att.data ? { base64: att.data } : att.data !== undefined ? { textContent: att.data } : {}),
    ...(att.ref ? { ref: att.ref } : att.kind === "image" && att.data ? { ref: att.data.startsWith("data:") ? att.data : `data:${att.mimeType ?? "image/jpeg"};base64,${att.data}` } : {}),
  }));
}

function toRichAttachments(atts?: readonly ChatAttachment[]): RichAttachment[] | undefined {
  if (!atts?.length) return undefined;
  return atts.map((att) => {
    const ref = att.ref ?? (att.kind === "image" && att.data
      ? (att.data.startsWith("data:") ? att.data : `data:${att.mimeType ?? "image/jpeg"};base64,${att.data}`)
      : undefined);
    return {
      kind: att.kind,
      name: att.name,
      ...(att.mimeType ? { mimeType: att.mimeType } : {}),
      ...(att.size !== undefined ? { size: att.size } : {}),
      ...(ref ? { ref } : {}),
    };
  });
}

function toRichMessage(message: ChatMessage): RichMessage {
  const attachments = toRichAttachments(message.attachments);
  return {
    id: message.id,
    role: message.role,
    text: message.text,
    ...(attachments ? { attachments } : {}),
    ...(message.thinking ? { thinking: message.thinking } : {}),
    ...(message.usage ? {
      usage: {
        inputTokens: message.usage.input,
        outputTokens: message.usage.output,
        ...(message.usage.cacheRead !== undefined ? { cacheReadTokens: message.usage.cacheRead } : {}),
        totalTokens: message.usage.total,
      },
    } : {}),
    ...(message.toolCallId ? { toolCallId: message.toolCallId } : {}),
    ...(message.toolName ? { toolName: message.toolName } : {}),
    ...(message.toolArgs !== undefined ? { toolArgs: message.toolArgs } : {}),
    ...(message.toolResult !== undefined ? { toolResult: message.toolResult } : {}),
    ...(message.toolStatus ? { toolStatus: message.toolStatus } : {}),
    ...(message.toolDurationMs !== undefined ? { toolDurationMs: message.toolDurationMs } : {}),
    ...(message.failed ? { failed: true, isError: true } : {}),
    ...(message.isCompaction ? { isCompaction: true } : {}),
    ...(message.compactionSummary ? { compactionSummary: message.compactionSummary } : {}),
  };
}

function localEntries({ messages, live, liveThinking, step, approval, error }: LocalState): Entry[] {
  const running = live !== null || liveThinking !== null || step !== null || approval !== null;
  const notes = new Map(messages.filter(({ end }) => end).map(({ id, end }) => [id, t(end === "stopped" ? "stopped" : "cutOff")]));
  const entries = withCopy(layoutTranscript(messages.map(toRichMessage)), running).map((entry): Entry => {
    const note = entry.kind === "text" ? notes.get(entry.id) : undefined;
    return note && entry.kind === "text" ? { ...entry, note } : entry;
  });
  if (liveThinking) entries.push({ kind: "liveThinking", id: "live-thinking", text: liveThinking });
  if (live) entries.push({ kind: "live", id: "live", text: live });
  if (!approval && (step || (live === "" && !liveThinking))) {
    let stepName = t("working");
    if (step) {
      if (step.name === "BackgroundResume") {
        stepName = t("resumingFromBackground");
      } else if (step.name === "Retrying") {
        const meta = (step.args ?? {}) as { delaySeconds?: number; attempt?: number; maxAttempts?: number };
        stepName = t("retryingModel", {
          delaySeconds: meta.delaySeconds ?? 1,
          attempt: meta.attempt ?? 1,
          maxAttempts: meta.maxAttempts ?? 10,
        });
      } else {
        stepName = step.name;
      }
    }
    entries.push({
      kind: "working",
      id: "working",
      name: stepName,
      detail: step?.detail ?? "",
      ...(step?.args !== undefined && step.name !== "Retrying" ? { args: step.args } : {}),
    });
  }
  if (error) entries.push({ kind: "problem", id: "problem", title: errorText(error.code), detail: error.message, retry: true });
  return entries;
}

function Talk({ talk }: { talk: LocalConversation }) {
  const { c } = useTheme();
  const router = useRouter();
  const leave = useLeave();
  const state = useStoreInSteps(talk.state);
  const services = useStore(providers);
  const catalog = useStore(modelsDevStatus);
  useEffect(() => { ensureModelsDevCatalog(); }, []);
  const fallbackPolicy = useStore(defaultApprovalPolicy);
  const localSkills = useStore(skills);
  const localPrompts = useStore(promptTemplates);
  const localWorkspaceFiles = useStore(workspaceFiles);
  const top = useBarInset();
  const wide = useWide();
  const list = useRef<TranscriptHandle>(null);
  const composer = useRef<ComposerHandle>(null);
  const [foot, setFoot] = useState(LINE);
  const [sheet, setSheet] = useState<"more" | "rename" | "instructions" | "model" | "switch" | "remove" | null>(null);
  const [usageMessage, setUsageMessage] = useState<RichMessage | null>(null);
  const [activityId, setActivityId] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findIdx, setFindIdx] = useState(0);
  const [promptDraft, setPromptDraft] = useState("");
  const pendingResendRef = useRef<
    | { kind: "edit"; messageId: string; text: string; done(confirmed: boolean): void }
    | { kind: "regenerate"; messageId: string }
    | { kind: "retryLast" }
    | null
  >(null);
  const [resendConfirmOpen, setResendConfirmOpen] = useState(false);
  const entries = useMemo(() => localEntries(state), [state]);
  const displayEntries = useMemo(() => groupTranscriptEntries(entries), [entries]);
  const findMatches = useMemo(() => (finding ? findMatchingEntryIds(displayEntries, findQuery) : []), [displayEntries, findQuery, finding]);
  const safeFindIdx = findMatches.length ? Math.min(findIdx, findMatches.length - 1) : 0;
  const highlightedId = finding && findMatches.length ? findMatches[safeFindIdx]! : null;
  useEffect(() => {
    if (highlightedId) list.current?.scrollToEntry(highlightedId);
  }, [highlightedId]);
  const activeActivity = useMemo(() => (activityId ? findTurnActivity(entries, activityId) : null), [activityId, entries]);
  const { chat, live, liveThinking, step, approval, hasOlder } = state;
  const provider = services.find((p) => p.id === chat.model.providerId) ?? null;
  const meta = useMemo(() => lookupModelMeta(chat.model.modelId, provider), [chat.model.modelId, provider, catalog]);
  const ctxUsage = useMemo(() => talk.contextUsage(), [state.messages, chat.model.modelId, catalog, talk]);
  const pct = Math.min(100, Math.round(ctxUsage.ratio * 100));
  const specLine = [
    `${formatTokenCount(meta.contextWindow)} ${t("modelCtxShort")}`,
    `${formatTokenCount(meta.maxOutputTokens)} ${t("modelOutShort")}`,
    meta.reasoning ? t("modelCapReasoning") : "",
    meta.toolCall ? t("modelCapTools") : "",
    meta.modalities.input.includes("image") ? t("modelCapVision") : "",
  ].filter(Boolean).join(" · ");
  const barNote = ctxUsage.tokens > 0
    ? `${t("phone")} · ${formatTokenCount(ctxUsage.tokens)} / ${formatTokenCount(ctxUsage.contextWindow)}`
    : t("phone");
  const otherWaiting = useOtherWaitingCount(PHONE, chat.id);
  const busy = live !== null || liveThinking !== null || step !== null || approval !== null;
  const policy = chat.approvalPolicy ?? fallbackPolicy;
  const archived = Boolean(chat.archived);
  const close = () => setSheet(null);
  const maker = makerOf(chat.model.modelId);
  const more = { name: "more" as const, label: t("more"), onPress: () => setSheet("more") };

  const toggleArchive = () => {
    const next = !archived;
    close();
    archiveChat(chat.id, next);
    if (next) {
      if (!wide) leave();
      toast(t("archivedToast"), {
        action: {
          label: t("undo"),
          onPress: () => {
            archiveChat(chat.id, false);
            toast(t("restoredToast"));
          },
        },
      });
    } else {
      toast(t("restoredToast"));
    }
  };

  const doFork = (throughMessageId?: string) => {
    close();
    feel.select();
    const title = throughMessageId ? t("branchTitle", { title: chat.title || t("untitled") }) : undefined;
    const forkedId = forkChat(chat.id, {
      ...(title ? { title } : {}),
      ...(throughMessageId ? { throughMessageId } : {}),
    });
    if (!forkedId) return;
    toast(t("forkedToast"));
    router.replace(`/chat/${forkedId}`);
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

  const requestRetryLast = () => {
    if (pendingResendRef.current?.kind === "edit") pendingResendRef.current.done(false);
    pendingResendRef.current = { kind: "retryLast" };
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
      void talk.editMessage(current.messageId, current.text).then((ok) => current.done(ok), () => current.done(false));
    } else if (current.kind === "regenerate") {
      void talk.regenerate(current.messageId);
    } else {
      void talk.retryLastPrompt();
    }
  };

  const handleDeleteMessage = (messageId: string) => {
    feel.select();
    if (talk.deleteMessage(messageId)) toast(t("deletedToast"));
  };

  const handleStop = () => {
    const res = talk.stop();
    if (res) {
      composer.current?.setText(res.retractedText, fromChatAttachments(res.retractedAttachments));
      toast(t("retractedToast"));
    }
  };

  const copyWholeConversation = async () => {
    close();
    const formatted = formatConversationForCopy(
      state.messages.map(toRichMessage),
      { user: t("roleUser"), assistant: t("roleAssistant") },
    );
    if (!formatted) return;
    await Clipboard.setStringAsync(formatted);
    toast(t("conversationCopied"));
  };

  const localSuggestions = useCallback((trigger: "/" | "@", query: string): ComposerSuggestion[] => {
    const needle = query.trim().toLowerCase();
    if (trigger === "/") {
      const skillItems: ComposerSuggestion[] = localSkills
        .filter((s) => s.enabled && (!needle || s.name.toLowerCase().includes(needle) || s.description.toLowerCase().includes(needle)))
        .map((s) => ({
          id: `skill:${s.id}`,
          label: `/${s.name}`,
          ...(s.description ? { description: s.description } : {}),
          insertText: `/${s.name} `,
          icon: "sparkles" as const,
        }));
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
      return [...skillItems, ...promptItems];
    }
    return localWorkspaceFiles
      .filter((f) => !needle || f.path.toLowerCase().includes(needle))
      .map((f) => ({
        id: `file:${f.path}`,
        label: `@${f.path}`,
        insertText: `@${f.path} `,
        icon: "file" as const,
      }));
  }, [localPrompts, localSkills, localWorkspaceFiles]);

  const doCompact = () => {
    close();
    feel.select();
    toast(t("compactStartedToast"));
    void talk.compact();
  };

  const doExport = async (format: "md" | "json") => {
    close();
    const content = format === "md" ? exportLocalChatMarkdown(chat.id) : exportLocalChatJson(chat.id);
    if (!content) return;
    try {
      await Share.share({ message: content, title: chat.title || t("untitled") });
    } catch {
      await Clipboard.setStringAsync(content);
      toast(t("copied"));
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen bar={(
        <Bar
          title={chat.title || t("untitled")}
          note={barNote}
          titleChevron={!wide}
          titleAlert={!wide && otherWaiting > 0}
          onTitlePress={() => setSheet(wide ? "more" : "switch")}
          {...(wide ? { leave: null } : {})}
          right={<GlassGroup controls={wide ? [more] : [{ name: "compose", label: t("newTitle"), onPress: () => router.push(`/new?on=${PHONE}`) }, more]} />}
        />
      )}>
        <Body>
          <MediaProvider caller={null} scope="phone" sessionId={chat.id}>
            <Transcript
              ref={list}
              entries={entries}
              busy={busy}
              top={top + (finding ? 58 : 0)}
              bottom={foot}
              highlightEntryId={highlightedId}
              onOlder={hasOlder ? () => talk.loadOlder() : undefined}
              footer={hasOlder ? <OlderSkeleton /> : null}
              onRetry={requestRetryLast}
              onEditMessage={!archived ? requestEditMessage : undefined}
              onDeleteMessage={!archived ? handleDeleteMessage : undefined}
              onRegenerateMessage={!archived ? requestRegenerate : undefined}
              onForkMessage={(messageId) => doFork(messageId)}
              onOpenReview={() => router.push("/workspace")}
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
          {entries.length === 0 && !busy ? (
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { justifyContent: "center", paddingTop: top, paddingBottom: foot }]}>
              <Empty icon="sparkles" text={t("emptyChat")} note={t("emptyChatNote", { model: chat.model.modelId })} />
            </View>
          ) : null}
          <Dock onSize={setFoot}>
            {!archived && state.queue.length ? (
              <QueueBar
                items={state.queue.map((q) => ({ id: q.id, text: q.text || q.attachments?.map((a) => a.name).join(", ") || "" }))}
                onMove={(id, dir) => { talk.moveQueued(id, dir); }}
                onPrioritize={(id) => { talk.prioritizeQueued(id); }}
                onEdit={(id) => {
                  const edited = talk.editQueued(id);
                  if (edited) composer.current?.setText(edited.text, fromChatAttachments(edited.attachments));
                }}
                onCancel={(id) => { talk.removeQueued(id); }}
              />
            ) : null}
            {archived ? (
              <Notice icon="archive" text={t("archivedNotice")} action={t("restore")} onAction={() => { archiveChat(chat.id, false); toast(t("restoredToast")); }} />
            ) : approval ? (
              <LocalDecision approval={approval} onDecide={(decision) => talk.decide(approval.requestId, decision)} />
            ) : (
              <Composer
                ref={composer}
                id={chat.id}
                expanded={sheet === "model"}
                placeholder={busy ? t("steerPlaceholder") : t("message")}
                onSend={(text, atts) => { list.current?.latest(); void talk.send(text, toChatAttachments(atts)); }}
                onSteer={busy ? (text, atts) => { void talk.steer(text, toChatAttachments(atts)); } : undefined}
                onStop={busy ? handleStop : undefined}
                onAttach={pickDraftAttachment}
                suggestions={localSuggestions}
              >
                {(short) => <Choice short={short} mark={maker ? <ServiceMark id={maker} size={15} color={c.ink2} /> : null} name={t("model")} label={chat.model.modelId} disabled={busy} onPress={() => setSheet("model")} />}
              </Composer>
            )}
          </Dock>
        </Body>
      </Screen>
      {!wide ? (
        <QuickSwitchSheet
          open={sheet === "switch"}
          currentMachineId={PHONE}
          currentSessionId={chat.id}
          onClose={close}
          onNew={() => router.push(`/new?on=${PHONE}`)}
        />
      ) : null}
      <ModelSheet open={sheet === "model"} onClose={close} options={phoneModels(services)} selected={chat.model} empty={t("noModels")} onChoose={({ providerId, modelId }) => { close(); talk.choose({ providerId, modelId }); rememberModel({ providerId, modelId }); }} />
      <Sheet open={sheet === "more"} docked centered title={chat.title || t("untitled")} note={chat.model.modelId} onClose={close}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: space.xs, paddingBottom: space.s, gap: space.m }}>
          <InsetGroup>
            <View style={{ padding: space.l, gap: space.s, borderBottomWidth: HAIR, borderBottomColor: c.line }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.s }}>
                <Text style={[type.label, { color: c.ink }]}>{t("contextUsageTitle")}</Text>
                <Text style={[type.note, { color: ctxUsage.tokens >= ctxUsage.autoThreshold ? c.signal : c.ink2, fontVariant: ["tabular-nums"] }]}>
                  {`${formatTokenCount(ctxUsage.tokens)} / ${formatTokenCount(ctxUsage.contextWindow)} (${pct}%)`}
                </Text>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: c.pressed, overflow: "hidden" }}>
                <View style={{ width: `${Math.max(pct, ctxUsage.tokens > 0 ? 2 : 0)}%`, height: "100%", borderRadius: 3, backgroundColor: ctxUsage.tokens >= ctxUsage.autoThreshold ? c.signal : c.ink }} />
              </View>
              <Text style={[type.caption, { color: c.ink3, fontWeight: "400" }]}>{specLine}</Text>
            </View>
            <View style={{ padding: space.l, gap: space.s }}>
              <Text style={[type.caption, { fontSize: 12.5, fontWeight: "600", color: c.ink3 }]}>{t("localApproval")}</Text>
              <Segmented
                label={t("localApproval")}
                value={policy}
                onChange={(next) => { talk.setApprovalPolicy(next); toast(t("permissionUpdatedToast")); }}
                options={POLICIES.map((value) => ({ value, label: t(`approval_${value}`) }))}
              />
            </View>
          </InsetGroup>

          <InsetGroup>
            <Row icon="search" title={t("findInChat")} onPress={() => { close(); setFinding(true); }} />
            <Row
              icon="sparkles"
              more
              title={t("customInstructions")}
              note={chat.systemPrompt ? chat.systemPrompt.slice(0, 48) : t("customInstructionsNote")}
              onPress={() => { setPromptDraft(chat.systemPrompt ?? ""); setSheet("instructions"); }}
            />
            <Row icon="folder" more title={t("localWorkspace")} onPress={() => { close(); router.push("/workspace"); }} />
            <Row icon="copy" title={t("copyConversation")} onPress={() => void copyWholeConversation()} />
            <Row icon="compact" title={t("compactContext")} onPress={doCompact} />
            <Row icon="branch" title={t("forkSession")} onPress={() => doFork()} />
            <Row icon="download" title={t("exportMarkdown")} onPress={() => void doExport("md")} />
            <Row last icon="code" title={t("exportJson")} onPress={() => void doExport("json")} />
          </InsetGroup>

          <InsetGroup>
            <Row icon={chat.pinned ? "unpin" : "pin"} title={t(chat.pinned ? "unpin" : "pin")} onPress={() => { close(); const next = !chat.pinned; pinChat(chat.id, next); toast(t(next ? "pinnedToast" : "unpinnedToast")); }} />
            <Row icon="rename" title={t("rename")} onPress={() => setSheet("rename")} />
            <Row last icon={archived ? "restore" : "archive"} title={t(archived ? "restore" : "archive")} onPress={toggleArchive} />
          </InsetGroup>

          <InsetGroup>
            <Row last danger icon="remove" title={t("deleteChat")} onPress={() => setSheet("remove")} />
          </InsetGroup>
        </ScrollView>
      </Sheet>
      <Confirm open={sheet === "remove"} title={t("deleteChat")} text={t("deleteChatConfirm")} action={t("deleteIt")} onClose={close} onConfirm={() => { if (wide) router.replace("/"); else router.dismissTo("/"); removeChat(chat.id); toast(t("deletedToast")); }} />
      <Confirm open={resendConfirmOpen} title={t("resendConfirmTitle")} text={t("resendConfirmBody")} action={t("resendConfirmAction")} onClose={closeResendConfirm} onConfirm={confirmResend} />
      <UsageSheet message={usageMessage} onClose={() => setUsageMessage(null)} />
      <TurnActivitySheet activity={activeActivity} onClose={() => setActivityId(null)} />
      <RenameSheet open={sheet === "rename"} value={chat.title} onClose={close} onSave={(name) => { renameChat(chat.id, name); toast(t("renamedToast")); }} />
      <Sheet open={sheet === "instructions"} docked centered title={t("customInstructions")} onClose={close} keepKeyboard>
        <View style={{ paddingHorizontal: space.l, paddingTop: space.xs, gap: space.m }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.s }}>
            {([
              ["presetConcise", "presetConciseBody"],
              ["presetReviewer", "presetReviewerBody"],
              ["presetTranslator", "presetTranslatorBody"],
            ] as const).map(([labelKey, bodyKey]) => (
              <Pressable
                key={labelKey}
                accessibilityRole="button"
                onPress={() => { feel.select(); setPromptDraft(t(bodyKey)); }}
                style={({ pressed }) => ({
                  height: 30,
                  paddingHorizontal: 12,
                  borderRadius: 15,
                  borderWidth: HAIR,
                  borderColor: c.line,
                  backgroundColor: pressed ? c.pressed : c.fill,
                  alignItems: "center",
                  justifyContent: "center",
                })}
              >
                <Text style={[type.caption, { color: c.ink, fontWeight: "600", includeFontPadding: false }]}>{t(labelKey)}</Text>
              </Pressable>
            ))}
          </View>
          <Field
            titled
            label={t("customInstructions")}
            value={promptDraft}
            onChangeText={setPromptDraft}
            multiline
            placeholder={t("customInstructionsPlaceholder")}
            style={{ minHeight: 140 }}
          />
          <View style={{ flexDirection: "row", gap: 10 }}>
            {chat.systemPrompt ? (
              <Button
                compact
                label={t("clear")}
                onPress={() => {
                  talk.setSystemPrompt("");
                  close();
                  toast(t("customInstructionsSaved"));
                }}
                style={{ flex: 1 }}
              />
            ) : null}
            <Button
              compact
              kind="primary"
              label={t("save")}
              onPress={() => {
                talk.setSystemPrompt(promptDraft);
                close();
                toast(t("customInstructionsSaved"));
              }}
              style={{ flex: 1.5 }}
            />
          </View>
        </View>
      </Sheet>
    </View>
  );
}

export default function LocalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const talk = openChat(id);
  return talk ? <Talk key={id} talk={talk} /> : <Gone />;
}

function Gone() {
  const top = useBarInset();
  return <Screen bar={<Bar title="" />}><View style={{ paddingTop: top }}><Empty text={t("gone")} /></View></Screen>;
}
