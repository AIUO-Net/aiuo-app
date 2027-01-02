import * as Notifications from "expo-notifications";
import { usePathname, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { AppState, Linking, Platform } from "react-native";

import { t } from "@/i18n";
import { links } from "@/machines/registry";
import { chats } from "@/models/registry";
import { alertFor, alertPath, type Phase, type Target } from "./conversation-alerts";

const channelId = "conversations";
async function permissions(manage = false) {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(channelId, {
      name: t("chatAlerts"), importance: Notifications.AndroidImportance.HIGH, sound: "default",
    });
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.status === "undetermined" || (manage && !current.granted && current.canAskAgain)) {
    return Notifications.requestPermissionsAsync();
  }
  if (manage) await Linking.openSettings();
  return current;
}

export function manageChatAlerts() {
  void permissions(true).catch(() => Linking.openSettings().catch(() => undefined));
}

export function useConversationNotifications() {
  const router = useRouter();
  const pathname = usePathname();
  const visible = useRef(pathname);
  visible.current = pathname;
  useEffect(() => {
    if (Platform.OS === "web") return;
    const viewing = (path: string) => AppState.currentState === "active" &&
      (path === visible.current || decodeURIComponent(path) === visible.current);
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
    const open = (response: Notifications.NotificationResponse) => {
      const path = alertPath(response.notification.request.content.data);
      if (!path) return;
      Notifications.clearLastNotificationResponse();
      if (!viewing(path)) router.navigate(path);
    };
    const listener = Notifications.addNotificationResponseReceivedListener(open);
    const last = Notifications.getLastNotificationResponse();
    if (last) open(last);

    let requested: ReturnType<typeof permissions> | undefined;
    let previous = new Map<string, Phase>();
    const sync = () => {
      const next = new Map<string, Phase>();
      const observe = (data: Target, phase: Phase) => {
        const path = alertPath(data);
        if (!path) return;
        next.set(path, phase);
        if (!requested && phase !== "idle" && AppState.currentState === "active") {
          requested = permissions();
          void requested.catch(() => { requested = undefined; });
        }
        const message = alertFor(previous.get(path), phase);
        if (!message || viewing(path)) return;
        void (async () => {
          await requested;
          if (!(await Notifications.getPermissionsAsync()).granted || viewing(path) || previous.get(path) !== phase) return;
          await Notifications.scheduleNotificationAsync({
            content: { title: t("chatAlerts"), body: t(message), sound: "default", data },
            trigger: Platform.OS === "android" ? { channelId } : null,
          });
        })().catch(() => undefined);
      };
      for (const { id, busy, waiting } of chats.get()) {
        observe({ id, machine: null }, waiting ? "waiting" : busy ? "running" : "idle");
      }
      for (const [machine, link] of links.get()) {
        const { sessions, waiting } = link.state.get();
        for (const { id, status } of sessions) observe({ id, machine }, waiting[id] ? "waiting" : status);
      }
      previous = next;
    };
    let stops: Array<() => void> = [];
    const bind = () => {
      stops.forEach(stop => stop());
      stops = [...links.get().values()].map(link => link.state.subscribe(sync));
      sync();
    };
    const unlink = links.subscribe(bind);
    const unchat = chats.subscribe(sync);
    bind();
    return () => {
      previous.clear();
      unlink(); unchat(); stops.forEach(stop => stop());
      listener.remove();
      Notifications.setNotificationHandler(null);
    };
  }, [router]);
}
