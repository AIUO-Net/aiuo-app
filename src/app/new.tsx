import { useLocalSearchParams } from "expo-router";

import { NewConversation } from "@/ui/NewConversation";

export default function New() {
  const { on } = useLocalSearchParams<{ on?: string }>();
  return <NewConversation on={on} />;
}
