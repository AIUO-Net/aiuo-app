import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useRef, useState } from "react";
import { ActivityIndicator, Share, Text, View } from "react-native";

import { errorText, t } from "@/i18n";
import { useStore, useStoreInSteps } from "@/lib/use-store";
import { withCopy } from "@/machines/entries";
import type { RichMessage } from "@/machines/messages";
import { layoutTranscript } from "@/machines/transcript";
import type { LocalConversation, LocalState } from "@/models/local-conversation";
import { makerOf } from "@/models/makers";
import { formatTokenCount } from "@/models/models-dev";
import {
  archiveChat,
  defaultApprovalPolicy,
  exportLocalChatJson,
  exportLocalChatMarkdown,
  forkChat,
  lookupModelMeta,
  modelsDevStatus,
  openChat,
  phoneModels,
  pinChat,
  providers,
  rememberModel,
  removeChat,
  renameChat,
} from "@/models/registry";
import type { ApprovalPolicy, ChatMessage } from "@/models/types";
import { radius, space, type, useTheme } from "@/theme";
import { Choice, Composer, Dock, LINE, type ComposerHandle } from "@/ui/Composer";
import { Empty, GlassGroup, Row, Segmented } from "@/ui/controls";
import { MediaProvider } from "@/ui/ImageViewer";
import { LocalDecision } from "@/ui/LocalDecision";
import { ModelSheet } from "@/ui/ModelSheet";
import { Notice } from "@/ui/Notice";
import { QuickSwitchSheet, useOtherWaitingCount } from "@/ui/QuickSwitchSheet";
import { RenameSheet } from "@/ui/RenameSheet";
import { Bar, Body, Screen, useBarInset, useLeave, useWide } from "@/ui/Screen";
import { ServiceMark } from "@/ui/ServiceMark";
import { Confirm, Sheet } from "@/ui/Sheet";
import { toast } from "@/ui/toast";
import { Transcript, type Entry, type TranscriptHandle } from "@/ui/Transcript";
import { PHONE } from "@/ui/use-places";

const POLICIES: readonly ApprovalPolicy[] = ["ask", "tiered", "auto"];

function toRichMessage(message: ChatMessage): RichMessage {
  return {
    id: message.id,
    role: message.role,
    text: message.text,
    ...(message.thinking ? { thinking: message.thinking } : {}),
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
    entries.push({
      kind: "working",
      id: "working",
      name: step?.name ?? t("working"),
      detail: step?.detail ?? "",
      ...(step?.args !== undefined ? { args: step.args } : {}),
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
  const fallbackPolicy = useStore(defaultApprovalPolicy);
  const top = useBarInset();
  const wide = useWide();
  const list = useRef<TranscriptHandle>(null);
  const composer = useRef<ComposerHandle>(null);
  const [foot, setFoot] = useState(LINE);
  const [sheet, setSheet] = useState<"more" | "rename" | "model" | "switch" | "remove" | null>(null);
  const entries = useMemo(() => localEntries(state), [state]);
  const { chat, live, liveThinking, step, approval, hasOlder } = state;
  const provider = services.find((p) => p.id === chat.model.providerId) ?? null;
  const meta = useMemo(() => lookupModelMeta(chat.model.modelId, provider), [chat.model.modelId, provider, catalog.fetchedAt]);
  const ctxUsage = useMemo(() => talk.contextUsage(), [state.messages, chat.model.modelId, catalog.fetchedAt, talk]);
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

  const doFork = () => {
    close();
    void Haptics.selectionAsync();
    const forkedId = forkChat(chat.id);
    if (!forkedId) return;
    toast(t("forkedToast"));
    router.replace(`/chat/${forkedId}`);
  };

  const doCompact = () => {
    close();
    void Haptics.selectionAsync();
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
              top={top}
              bottom={foot}
              onOlder={hasOlder ? () => talk.loadOlder() : undefined}
              footer={hasOlder ? <ActivityIndicator accessibilityLabel={t("older")} color={c.ink3} style={{ padding: space.l }} /> : null}
              onRetry={() => void talk.retry()}
              onReuse={!archived ? (text) => composer.current?.setText(text) : undefined}
            />
          </MediaProvider>
          <Dock onSize={setFoot}>
            {archived ? (
              <Notice icon="archive" text={t("archivedNotice")} action={t("restore")} onAction={() => { archiveChat(chat.id, false); toast(t("restoredToast")); }} />
            ) : approval ? (
              <LocalDecision approval={approval} onDecide={(decision) => talk.decide(approval.requestId, decision)} />
            ) : (
              <Composer ref={composer} id={chat.id} expanded={sheet === "model"} placeholder={t("message")} disabled={busy} onSend={(text) => { list.current?.latest(); void talk.send(text); }} onStop={busy ? () => talk.stop() : undefined}>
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
      <Sheet open={sheet === "more"} title={chat.title || t("untitled")} note={chat.model.modelId} onClose={close}>
        <View style={{ marginHorizontal: space.xl, marginBottom: space.s, padding: space.m, borderRadius: radius.m, backgroundColor: c.fill, gap: space.xs }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text style={[type.label, { color: c.ink }]}>{t("contextUsageTitle")}</Text>
            <Text style={[type.note, { color: ctxUsage.tokens >= ctxUsage.autoThreshold ? c.signal : c.ink2 }]}>
              {`${formatTokenCount(ctxUsage.tokens)} / ${formatTokenCount(ctxUsage.contextWindow)} (${pct}%)`}
            </Text>
          </View>
          <View style={{ height: 5, borderRadius: 3, backgroundColor: c.pressed, overflow: "hidden" }}>
            <View style={{ width: `${Math.max(pct, ctxUsage.tokens > 0 ? 2 : 0)}%`, height: "100%", borderRadius: 3, backgroundColor: ctxUsage.tokens >= ctxUsage.autoThreshold ? c.signal : c.ink }} />
          </View>
          <Text style={[type.note, { color: c.ink2 }]}>{specLine}</Text>
        </View>
        <View style={{ paddingHorizontal: space.xl, paddingVertical: space.m, gap: space.s }}>
          <Text style={[type.label, { color: c.ink2 }]}>{t("localApproval")}</Text>
          <Segmented
            label={t("localApproval")}
            value={policy}
            onChange={(next) => { talk.setApprovalPolicy(next); toast(t("permissionUpdatedToast")); }}
            options={POLICIES.map((value) => ({ value, label: t(`approval_${value}`) }))}
          />
        </View>
        <Row icon="folder" more title={t("localWorkspace")} onPress={() => { close(); router.push("/workspace"); }} />
        <Row icon="compact" title={t("compactContext")} onPress={doCompact} />
        <Row icon="branch" title={t("forkSession")} onPress={doFork} />
        <Row icon="download" title={t("exportMarkdown")} onPress={() => void doExport("md")} />
        <Row icon="code" title={t("exportJson")} onPress={() => void doExport("json")} />
        <Row icon={chat.pinned ? "unpin" : "pin"} title={t(chat.pinned ? "unpin" : "pin")} onPress={() => { close(); const next = !chat.pinned; pinChat(chat.id, next); toast(t(next ? "pinnedToast" : "unpinnedToast")); }} />
        <Row icon="rename" title={t("rename")} onPress={() => setSheet("rename")} />
        <Row icon={archived ? "restore" : "archive"} title={t(archived ? "restore" : "archive")} onPress={toggleArchive} />
        <Row last danger icon="remove" title={t("deleteChat")} onPress={() => setSheet("remove")} />
      </Sheet>
      <Confirm open={sheet === "remove"} title={t("deleteChat")} text={t("deleteChatConfirm")} action={t("deleteIt")} onClose={close} onConfirm={() => { if (wide) router.replace("/"); else router.dismissTo("/"); removeChat(chat.id); toast(t("deletedToast")); }} />
      <RenameSheet open={sheet === "rename"} value={chat.title} onClose={close} onSave={(name) => { renameChat(chat.id, name); toast(t("renamedToast")); }} />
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
