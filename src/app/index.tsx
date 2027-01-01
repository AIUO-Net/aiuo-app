import { useLocalSearchParams } from "expo-router";

import { Conversations, useStarted } from "@/ui/Conversations";
import { NewConversation } from "@/ui/NewConversation";
import { useWide } from "@/ui/Screen";
import { Start } from "@/ui/Start";

export default function Home() {
  const wide = useWide();
  const { on, write } = useLocalSearchParams<{ on?: string; write?: string }>();
  if (!useStarted()) return <Start />;
  // Where the list has a place of its own, there is room to begin something. The keyboard waits until that is asked for (`write`).
  return wide ? <NewConversation key={`${on ?? ""}/${write ?? ""}`} on={on} pane focus={Boolean(write)} /> : <Conversations />;
}
