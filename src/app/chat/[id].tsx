import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useRef, useState } from "react";
import { View } from "react-native";

import { errorText, t } from "@/i18n";
import { useStore, useStoreInSteps } from "@/lib/use-store";
import { withCopy } from "@/machines/entries";
import { layoutTranscript } from "@/machines/transcript";
import type { LocalConversation, LocalState } from "@/models/local-conversation";
import { makerOf } from "@/models/makers";
import { openChat, phoneModels, providers, rememberModel, removeChat, renameChat } from "@/models/registry";
import { useTheme } from "@/theme";
import { Choice, Composer, Dock, LINE } from "@/ui/Composer";
import { Empty, GlassGroup, Row } from "@/ui/controls";
import { MediaProvider } from "@/ui/ImageViewer";
import { ModelSheet } from "@/ui/ModelSheet";
import { RenameSheet } from "@/ui/RenameSheet";
import { Bar, Body, Screen, useBarInset, useWide } from "@/ui/Screen";
import { ServiceMark } from "@/ui/ServiceMark";
import { Confirm, Sheet } from "@/ui/Sheet";
import { Transcript, type Entry, type TranscriptHandle } from "@/ui/Transcript";
import { PHONE } from "@/ui/use-places";

function localEntries({ messages, live, error }: LocalState): Entry[] {
  const notes = new Map(messages.filter(({ end }) => end).map(({ id, end }) => [id, t(end === "stopped" ? "stopped" : "cutOff")]));
  const entries = withCopy(layoutTranscript(messages.map(({ id, role, text }) => ({ id, role, text }))), live !== null).map((entry): Entry => {
    const note = entry.kind === "text" ? notes.get(entry.id) : undefined;
    return note && entry.kind === "text" ? { ...entry, note } : entry;
  });
  if (live) entries.push({ kind: "live", id: "live", text: live });
  else if (live === "") entries.push({ kind: "working", id: "working", name: t("working"), detail: "" });
  if (error) entries.push({ kind: "problem", id: "problem", title: errorText(error.code), detail: error.message, retry: true });
  return entries;
}

function Talk({ talk }: { talk: LocalConversation }) {
  const { c } = useTheme();
  const router = useRouter();
  const state = useStoreInSteps(talk.state);
  const services = useStore(providers);
  const top = useBarInset();
  const wide = useWide();
  const list = useRef<TranscriptHandle>(null);
  const [foot, setFoot] = useState(LINE);
  const [sheet, setSheet] = useState<"more" | "rename" | "model" | "remove" | null>(null);
  const entries = useMemo(() => localEntries(state), [state]);
  const { chat, live } = state;
  const busy = live !== null;
  const close = () => setSheet(null);
  const maker = makerOf(chat.model.modelId);
  const more = { name: "more" as const, label: t("more"), onPress: () => setSheet("more") };
  return (
    <View style={{ flex: 1 }}>
      <Screen bar={<Bar title={chat.title || t("untitled")} note={t("phone")} {...(wide ? { leave: null } : {})} right={<GlassGroup controls={wide ? [more] : [{ name: "compose", label: t("newTitle"), onPress: () => router.push(`/new?on=${PHONE}`) }, more]} />} />}>
        <Body>
          <MediaProvider caller={null} scope="phone" sessionId={chat.id}>
            <Transcript ref={list} entries={entries} top={top} bottom={foot} onRetry={() => void talk.retry()} />
          </MediaProvider>
          <Dock onSize={setFoot}>
            <Composer id={chat.id} expanded={sheet === "model"} placeholder={t("message")} disabled={busy} onSend={(text) => { list.current?.latest(); void talk.send(text); }} onStop={busy ? () => talk.stop() : undefined}>
              {(short) => <Choice short={short} mark={maker ? <ServiceMark id={maker} size={15} color={c.ink2} /> : null} name={t("model")} label={chat.model.modelId} disabled={busy} onPress={() => setSheet("model")} />}
            </Composer>
          </Dock>
        </Body>
      </Screen>
      <ModelSheet open={sheet === "model"} onClose={close} options={phoneModels(services)} selected={chat.model} empty={t("noModels")} onChoose={({ providerId, modelId }) => { close(); talk.choose({ providerId, modelId }); rememberModel({ providerId, modelId }); }} />
      <Sheet open={sheet === "more"} title={chat.title || t("untitled")} onClose={close}>
        <Row icon="rename" title={t("rename")} onPress={() => setSheet("rename")} />
        <Row last danger icon="remove" title={t("deleteChat")} onPress={() => setSheet("remove")} />
      </Sheet>
      <Confirm open={sheet === "remove"} title={t("deleteChat")} text={t("deleteChatConfirm")} action={t("deleteIt")} onClose={close} onConfirm={() => { router.dismissTo("/"); removeChat(chat.id); }} />
      <RenameSheet open={sheet === "rename"} value={chat.title} onClose={close} onSave={(name) => renameChat(chat.id, name)} />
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
