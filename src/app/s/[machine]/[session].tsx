import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { errorText, has, t } from "@/i18n";
import { takeOver } from "@/lib/handoff";
import { useStore, useStoreInSteps } from "@/lib/use-store";
import { remoteEntries } from "@/machines/entries";
import type { MachineLink } from "@/machines/link";
import { links, machines } from "@/machines/registry";
import { RemoteConversation, errorCode } from "@/machines/remote-conversation";
import { needsUser, type Machine } from "@/machines/types";
import type { LanModelCatalog, LanThinking } from "@/racp";
import { radius, space, type, useTheme } from "@/theme";
import { Choice, Composer, Dock } from "@/ui/Composer";
import { Empty, IconButton, Row } from "@/ui/controls";
import { Decision, canDecide } from "@/ui/Decision";
import { ModelSheet } from "@/ui/ModelSheet";
import { Notice } from "@/ui/Notice";
import { troubleText } from "@/ui/Plate";
import { RenameSheet } from "@/ui/RenameSheet";
import { Header, Screen } from "@/ui/Screen";
import { Sheet } from "@/ui/Sheet";
import { toast } from "@/ui/toast";
import { Transcript } from "@/ui/Transcript";

const levelName = (level: string) => { const key = `thinking_${level}`; return has(key) ? t(key) : level; };
const report = (error: unknown) => toast(errorText(errorCode(error)));

function Models({ talk, open, onClose }: { talk: RemoteConversation; open: boolean; onClose(): void }) {
  const [catalog, setCatalog] = useState<LanModelCatalog | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    let live = true;
    talk.models().then((next) => { if (live) { setCatalog(next); setProblem(null); } }, (error) => { if (live) setProblem(errorText(errorCode(error))); });
    return () => { live = false; };
  }, [attempt, open, talk]);
  return (
    <ModelSheet
      open={open} onClose={onClose} options={catalog?.items ?? null} selected={catalog?.selected ?? null} problem={problem} onRetry={() => { setProblem(null); setAttempt((count) => count + 1); }} empty={t("err_MODEL_NOT_CONFIGURED")}
      onChoose={({ providerId, modelId }) => { onClose(); if (catalog) talk.selectModel({ providerId, modelId, revision: catalog.revision }).catch(report); }}
    />
  );
}

function Levels({ talk, thinking, open, onClose }: { talk: RemoteConversation; thinking: LanThinking; open: boolean; onClose(): void }) {
  const { c } = useTheme();
  return (
    <Sheet open={open} title={t("thinking")} onClose={onClose}>
      <View style={{ marginHorizontal: space.l, borderRadius: radius.l, overflow: "hidden", backgroundColor: c.surface }}>
        {thinking.levels.map((level, index) => (
          <Row key={level} title={levelName(level)} selected={level === thinking.level} last={index === thinking.levels.length - 1} onPress={() => { onClose(); if (level !== thinking.level) talk.selectThinking(level, thinking.revision).catch(report); }} />
        ))}
      </View>
    </Sheet>
  );
}

function Queue({ talk, items }: { talk: RemoteConversation; items: ReadonlyArray<{ id: string; text: string }> }) {
  const { c } = useTheme();
  if (!items.length) return null;
  return (
    <View style={{ paddingLeft: space.l, paddingRight: space.xs, paddingBottom: space.xs }}>
      {items.map(({ id, text }) => (
        <View key={id} style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
          <Text style={[type.label, { color: c.ink3 }]}>{t("queued")}</Text>
          <Text numberOfLines={1} style={[type.note, { color: c.ink2, flex: 1 }]}>{text}</Text>
          <IconButton name="close" label={t("cancelQueued")} size={16} color={c.ink3} onPress={() => void talk.cancelQueued(id).catch(report)} />
        </View>
      ))}
    </View>
  );
}

function Talk({ link, machine, sessionId }: { link: MachineLink; machine: Machine; sessionId: string }) {
  const { c } = useTheme();
  const router = useRouter();
  const [talk] = useState(() => new RemoteConversation(link, sessionId));
  const [sheet, setSheet] = useState<"more" | "rename" | "model" | "thinking" | null>(null);
  useEffect(() => {
    const first = takeOver(sessionId);
    const leave = talk.open();
    if (first) void talk.send(first);
    return leave;
  }, [sessionId, talk]);
  const state = useStoreInSteps(talk.state);
  const { status } = useStore(link.state);
  const entries = useMemo(() => remoteEntries(state), [state]);
  const { view, phase } = state;
  const session = view?.session;
  const online = status === "online";
  const close = () => setSheet(null);
  const organize = (change: Parameters<RemoteConversation["organize"]>[0]) => talk.organize(change).catch(report);

  const closed = !session ? null
    : session.readOnly ? { icon: "desktop" as const, text: t("readOnly") }
      : session.projectArchived ? { icon: "archive" as const, text: t("archivedProject") }
        : session.archived ? { icon: "archive" as const, text: t("archivedNotice"), action: t("restore"), onAction: () => void organize({ archived: false }) } : null;
  const busy = Boolean(view?.activeTurnId ?? view?.waiting) || Boolean(view?.queue.length);
  const decision = view && !closed && canDecide(view) ? <Decision view={view} talk={talk} online={online} /> : null;

  const body = phase === "gone" ? <View style={{ flex: 1 }}><Empty text={t("gone")} /></View> : (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      {phase === "loading" && !entries.length
        ? <View style={{ flex: 1, justifyContent: "center" }}><ActivityIndicator color={c.ink3} /></View>
        : <Transcript entries={entries} onOlder={state.hasOlder ? () => void talk.loadOlder() : undefined} footer={state.hasOlder ? <ActivityIndicator color={c.ink3} style={{ padding: space.l }} /> : null} onRetry={(id) => void talk.retry(id)} onDiscard={(id) => talk.discard(id)} />}
      {online ? null : <Notice icon={needsUser(status) ? "warning" : "retry"} text={troubleText(status, machine.name)} {...(status === "refused" || status === "identity" ? { action: t("pairAgain"), onAction: () => router.push("/pair") } : {})} />}
      {view ? <Queue talk={talk} items={view.queue} /> : null}
      {view?.waiting && !decision && !closed ? <Notice icon="warning" text={t("needApprover")} /> : null}
      {closed ? <Dock><Notice {...closed} /></Dock> : decision ?? (
        <Composer id={sessionId} placeholder={view?.activeTurnId ? t("followUp") : t("message")} disabled={!online || !view} onSend={(text) => void talk.send(text)} onStop={view?.activeTurnId && online ? () => void talk.stop().catch(report) : undefined}>
          {view?.canSelectModel ? <Choice name={t("model")} label={view.modelLabel ?? t("defaultModel")} disabled={busy || !online} onPress={() => setSheet("model")} /> : null}
          {view?.thinking && view.thinking.levels.length > 1 ? <Choice icon="thinking" name={t("thinking")} label={levelName(view.thinking.level)} disabled={busy || !online} onPress={() => setSheet("thinking")} /> : null}
        </Composer>
      )}
    </KeyboardAvoidingView>
  );

  return (
    <View style={{ flex: 1 }}>
      <Screen header={(
        <Header line title={session?.title || (session ? t("untitled") : "")} note={[machine.name, session ? session.projectLabel ?? t("temporary") : ""].filter(Boolean).join(" · ")}
          right={session ? <IconButton name="more" label={t("more")} disabled={!online} onPress={() => setSheet("more")} /> : null} />
      )}>{body}</Screen>
      <Models talk={talk} open={sheet === "model"} onClose={close} />
      {view?.thinking ? <Levels talk={talk} thinking={view.thinking} open={sheet === "thinking"} onClose={close} /> : null}
      {session ? (
        <>
          <Sheet open={sheet === "more"} title={session.title || t("untitled")} onClose={close}>
            <View style={{ marginHorizontal: space.l, borderRadius: radius.l, overflow: "hidden", backgroundColor: c.surface }}>
              <Row icon="rename" title={t("rename")} onPress={() => setSheet("rename")} />
              <Row icon={session.pinned ? "unpin" : "pin"} title={t(session.pinned ? "unpin" : "pin")} onPress={() => { close(); void organize({ pinned: !session.pinned }); }} />
              <Row last icon={session.archived ? "restore" : "archive"} title={t(session.archived ? "restore" : "archive")} onPress={() => { close(); void organize({ archived: !session.archived }); }} />
            </View>
          </Sheet>
          <RenameSheet open={sheet === "rename"} value={session.title} onClose={close} onSave={(name) => void organize({ name })} />
        </>
      ) : null}
    </View>
  );
}

export default function RemoteScreen() {
  const { machine: machineId, session: sessionId } = useLocalSearchParams<{ machine: string; session: string }>();
  const link = useStore(links).get(machineId);
  const machine = useStore(machines).find(({ id }) => id === machineId);
  if (!link || !machine) return <Screen header={<Header title="" />}><Empty text={t("gone")} /></Screen>;
  // A computer that moved to another address gets a new link; the conversation starts over on it.
  return <Talk key={`${sessionId}/${machine.endpoints.join()}`} link={link} machine={machine} sessionId={sessionId} />;
}
