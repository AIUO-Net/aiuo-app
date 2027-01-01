import { useLocalSearchParams } from "expo-router";

import { NewConversation } from "@/ui/NewConversation";

export default function New() {
  const { on, project } = useLocalSearchParams<{ on?: string; project?: string }>();
  return <NewConversation on={on} initialProject={project} />;
}
