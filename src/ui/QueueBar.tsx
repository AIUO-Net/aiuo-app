import { feel } from "./feel";
import { Text } from "react-native";
import Animated from "react-native-reanimated";

import { t } from "@/i18n";
import { newId } from "@/lib/id";
import type { DraftAttachment } from "@/machines/attachments";
import { pickDeviceAttachment } from "@/models/native-device-files";
import { space, type, useTheme } from "@/theme";

import { HAIR, IconButton } from "./controls";
import { useArrival } from "./motion";
import { toast } from "./toast";

export type QueueItem = {
  id: string;
  text: string;
};

/**
 * Shared queued-prompts bar matching PI-Desktop `ComposerStatus.tsx`:
 * supports Move up, Move down, Send now (prioritize), Edit (cancel & refill composer), and Remove.
 */
export function QueueBar({
  items,
  canReorder = true,
  canPrioritize = true,
  onMove,
  onPrioritize,
  onEdit,
  onCancel,
}: {
  items: readonly QueueItem[];
  canReorder?: boolean;
  canPrioritize?: boolean;
  onMove?: ((id: string, direction: "up" | "down") => void) | undefined;
  onPrioritize?: ((id: string) => void) | undefined;
  onEdit?: ((id: string) => void) | undefined;
  onCancel(id: string): void;
}) {
  const { c } = useTheme();
  const arrival = useArrival();
  if (!items.length) return null;
  return (
    <>
      {items.map((item, index) => (
        <Animated.View
          key={item.id}
          {...arrival}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 2,
            minHeight: 42,
            paddingLeft: space.l,
            paddingRight: space.xs,
            borderBottomWidth: HAIR,
            borderBottomColor: c.line,
          }}
        >
          <Text style={[type.caption, { color: c.ink3, marginRight: space.xs, fontVariant: ["tabular-nums"] }]}>
            {items.length > 1 ? `${t("queued")} ${index + 1}` : t("queued")}
          </Text>
          <Text numberOfLines={1} style={[type.note, { color: c.ink, flex: 1 }]}>
            {item.text}
          </Text>
          {canReorder && onMove && items.length > 1 ? (
            <>
              <IconButton
                name="up"
                label={t("moveQueuedUp")}
                size={14}
                box={30}
                color={c.ink2}
                disabled={index === 0}
                onPress={() => { feel.select(); onMove(item.id, "up"); }}
              />
              <IconButton
                name="down"
                label={t("moveQueuedDown")}
                size={14}
                box={30}
                color={c.ink2}
                disabled={index === items.length - 1}
                onPress={() => { feel.select(); onMove(item.id, "down"); }}
              />
            </>
          ) : null}
          {canPrioritize && onPrioritize ? (
            <IconButton
              name="zap"
              label={t("sendNow")}
              size={14}
              box={30}
              color={c.ink}
              onPress={() => { feel.tap(); onPrioritize(item.id); }}
            />
          ) : null}
          {onEdit ? (
            <IconButton
              name="rename"
              label={t("editQueued")}
              size={14}
              box={30}
              color={c.ink2}
              onPress={() => { feel.select(); onEdit(item.id); }}
            />
          ) : null}
          <IconButton
            name="close"
            label={t("cancelQueued")}
            size={15}
            box={30}
            color={c.ink2}
            onPress={() => { feel.tap(); onCancel(item.id); }}
          />
        </Animated.View>
      ))}
    </>
  );
}

/** Shared native OS attachment picker for Composer (both local and remote chats). */
export async function pickDraftAttachment(kind: "image" | "file"): Promise<DraftAttachment | null> {
  const res = await pickDeviceAttachment(kind);
  if (!res.ok) {
    if (!res.cancelled) {
      toast(res.error?.includes("12 MB") ? t("attachmentTooLarge") : t("attachmentFailed"));
    }
    return null;
  }
  const attKind = res.kind === "image" ? "image" : "file";
  const mimeType = res.mimeType || (attKind === "image" ? "image/jpeg" : "application/octet-stream");
  return {
    id: newId(),
    kind: attKind,
    name: res.name || "attachment",
    mimeType,
    size: res.size ?? 0,
    ...(res.base64 ? { base64: res.base64 } : {}),
    ...(res.textContent !== undefined ? { textContent: res.textContent } : {}),
    ...(attKind === "image" && res.base64 ? { ref: `data:${mimeType};base64,${res.base64}` } : {}),
  };
}
