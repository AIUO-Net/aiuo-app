import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Alert, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { errorText, t } from "@/i18n";
import { useStore, useStoreInSteps } from "@/lib/use-store";
import { withCopy } from "@/machines/entries";
import { layoutTranscript } from "@/machines/transcript";
import type { LocalConversation, LocalState } from "@/models/local-conversation";
import { openChat, phoneModels, providers, rememberModel, removeChat, renameChat } from "@/models/registry";
import { radius, space, useTheme } from "@/theme";
import { Choice, Composer } from "@/ui/Composer";
import { Empty, IconButton, Row } from "@/ui/controls";
import { ModelSheet } from "@/ui/ModelSheet";
import { RenameSheet } from "@/ui/RenameSheet";
import { Header, Screen } from "@/ui/Screen";
import { Sheet } from "@/ui/Sheet";
import { Transcript, type Entry } from "@/ui/Transcript";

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
  const [sheet, setSheet] = useState<"more" | "rename" | "model" | null>(null);
  const entries = useMemo(() => localEntries(state), [state]);
  const { chat, live } = state;
  const busy = live !== null;
  const close = () => setSheet(null);
  const remove = () => {
    close();
    Alert.alert(t("deleteChat"), t("deleteChatConfirm"), [{ text: t("cancel"), style: "cancel" }, { text: t("deleteChat"), style: "destructive", onPress: () => { router.dismissTo("/"); removeChat(chat.id); } }]);
  };
  return (
    <View style={{ flex: 1 }}>
      <Screen header={<Header line title={chat.title || t("untitled")} note={t("phone")} right={<IconButton name="more" label={t("more")} onPress={() => setSheet("more")} />} />}>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <Transcript entries={entries} onRetry={() => void talk.retry()} />
          <Composer id={chat.id} placeholder={t("message")} disabled={busy} onSend={(text) => void talk.send(text)} onStop={busy ? () => talk.stop() : undefined}>
            <Choice name={t("model")} label={chat.model.modelId} disabled={busy} onPress={() => setSheet("model")} />
          </Composer>
        </KeyboardAvoidingView>
      </Screen>
      <ModelSheet open={sheet === "model"} onClose={close} options={phoneModels(services)} selected={chat.model} empty={t("noModels")} onChoose={({ providerId, modelId }) => { close(); talk.choose({ providerId, modelId }); rememberModel({ providerId, modelId }); }} />
      <Sheet open={sheet === "more"} title={chat.title || t("untitled")} onClose={close}>
        <View style={{ marginHorizontal: space.l, borderRadius: radius.l, overflow: "hidden", backgroundColor: c.surface }}>
          <Row icon="rename" title={t("rename")} onPress={() => setSheet("rename")} />
          <Row last danger icon="remove" title={t("deleteChat")} onPress={remove} />
        </View>
      </Sheet>
      <RenameSheet open={sheet === "rename"} value={chat.title} onClose={close} onSave={(name) => renameChat(chat.id, name)} />
    </View>
  );
}

export default function LocalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const talk = openChat(id);
  return talk ? <Talk key={id} talk={talk} /> : <Screen header={<Header title="" />}><Empty text={t("gone")} /></Screen>;
}
