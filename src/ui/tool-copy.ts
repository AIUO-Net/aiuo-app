import { t } from "@/i18n";
import { toolKind, type ToolKind } from "@/lib/tools";

import type { IconName } from "./Icon";

const ICONS: Record<ToolKind, IconName> = {
  run: "terminal", read: "file", edit: "rename", write: "rename", search: "search", find: "folder", web: "globe", agent: "agent", ask: "question", plan: "list",
};
export function toolIcon(name: string): IconName {
  const kind = toolKind(name);
  return kind ? ICONS[kind] : "tool";
}
/** One word for a step that is listed. */
export function toolWord(name: string): string {
  const kind = toolKind(name);
  return kind ? t(`tool_${kind}`) : name;
}
/** What a tool asks to do. */
export function toolRequest(name: string): string {
  const kind = toolKind(name);
  return kind ? t(`request_${kind}`) : t("request_other", { name });
}
