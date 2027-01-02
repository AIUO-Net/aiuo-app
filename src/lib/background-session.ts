import { requireOptionalNativeModule } from "expo";
import { addNetworkStateListener, getNetworkStateAsync } from "expo-network";
import { AppState, Platform, type AppStateStatus } from "react-native";

import { language, t } from "@/i18n";
import {
  createBackgroundGuard,
  createBackgroundLifecycleController,
  type ActiveLocalSummary,
  type AppLifecycleState,
  type BackgroundLifecycle,
  type NativeBackgroundSessionAdapter,
} from "./background-guard";

type EventSubscription = { remove(): void };

type NativeBackgroundSessionModule = {
  begin(title?: string | null, body?: string | null): Promise<{ ok: boolean; error?: string }>;
  update(title?: string | null, body?: string | null): Promise<{ ok: boolean; error?: string }>;
  end(): Promise<{ ok: boolean }>;
  getStatus(): Promise<{ platform: string; active: boolean; remainingSeconds?: number }>;
  addListener?(eventName: string, listener: (payload: Record<string, unknown>) => void): EventSubscription;
};

let cachedNative: NativeBackgroundSessionModule | null | undefined;
function getNative(): NativeBackgroundSessionModule | null {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return null;
  if (cachedNative === undefined) {
    cachedNative = requireOptionalNativeModule<NativeBackgroundSessionModule>("AiuoBackgroundSession");
  }
  return cachedNative;
}

const nativeAdapter: NativeBackgroundSessionAdapter = {
  async begin(title, body) {
    const mod = getNative();
    if (!mod) return { ok: false };
    try {
      return await mod.begin(title, body);
    } catch {
      return { ok: false };
    }
  },
  async update(title, body) {
    const mod = getNative();
    if (!mod) return { ok: false };
    try {
      return await mod.update(title, body);
    } catch {
      return { ok: false };
    }
  },
  async end() {
    const mod = getNative();
    if (!mod) return { ok: true };
    try {
      return await mod.end();
    } catch {
      return { ok: true };
    }
  },
};

export const nativeBackgroundSession = {
  get supported(): boolean {
    return (Platform.OS === "ios" || Platform.OS === "android") && getNative() !== null;
  },
  begin: nativeAdapter.begin,
  update: nativeAdapter.update,
  end: nativeAdapter.end,
  onExpiring(listener: (reason: string) => void): () => void {
    const mod = getNative();
    if (!mod?.addListener) return () => undefined;
    const sub = mod.addListener("onBackgroundExpiring", (payload) => {
      listener(typeof payload?.reason === "string" ? payload.reason : "expiration");
    });
    return () => {
      try {
        sub.remove();
      } catch {
        // ignore cleanup errors
      }
    };
  },
};

function toLifecycleState(status: AppStateStatus | string | null | undefined): AppLifecycleState {
  if (status === "background") return "background";
  if (status === "inactive" || status === "extension") return "inactive";
  return "active";
}

function waitMs(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function waitForNetworkSettle(signal: AbortSignal): Promise<boolean> {
  if (!(await waitMs(350, signal))) return false;
  try {
    const state = await getNetworkStateAsync();
    if (signal.aborted) return false;
    if (state.isConnected !== false) return true;
  } catch {
    return !signal.aborted;
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      try {
        sub.remove();
      } catch {
        // ignore
      }
      resolve(ok);
    };
    const onAbort = () => finish(false);
    const timer = setTimeout(() => finish(!signal.aborted), 4_000);
    const sub = addNetworkStateListener(({ isConnected }) => {
      if (isConnected) finish(true);
    });
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

const lifecycleController = createBackgroundLifecycleController({
  initialState: toLifecycleState(AppState.currentState),
  afterForeground: waitForNetworkSettle,
});

let lifecycleStarted = false;
function ensureLifecycleListeners(): void {
  if (lifecycleStarted || Platform.OS === "web") return;
  lifecycleStarted = true;
  AppState.addEventListener("change", (next) => {
    lifecycleController.setAppState(toLifecycleState(next));
  });
  nativeBackgroundSession.onExpiring(() => {
    lifecycleController.notifyExpiring();
  });
}

ensureLifecycleListeners();

/** Process-wide AppState + OS expiration lifecycle used by LocalConversation. */
export const localBackgroundLifecycle: BackgroundLifecycle = lifecycleController;

function formatGuardCopy(summary: ActiveLocalSummary): { title: string; body: string } {
  if (summary.busyCount > 1) {
    return {
      title: t("bgTaskRunningManyTitle", { count: summary.busyCount }),
      body: summary.waitingCount > 0 ? t("bgTaskWaitingBody") : t("bgTaskRunningBody"),
    };
  }
  const title = summary.firstTitle.trim() || t("bgTaskRunningTitle");
  return {
    title,
    body: summary.waitingCount > 0 ? t("bgTaskWaitingBody") : t("bgTaskRunningBody"),
  };
}

export type LocalChatWatchSource = {
  get(): ReadonlyArray<{ title: string; busy: boolean; waiting: boolean }>;
  subscribe(listener: () => void): () => void;
};

/**
 * Keeps native Android Foreground Service / iOS UIBackgroundTask active whenever at least one
 * local conversation is running, and tears it down automatically when all local chats are idle.
 */
export function startLocalBackgroundGuard(source: LocalChatWatchSource): () => void {
  if (Platform.OS === "web") return () => undefined;
  ensureLifecycleListeners();

  const guard = createBackgroundGuard(nativeAdapter, formatGuardCopy);
  const sync = () => {
    const list = source.get();
    let busyCount = 0;
    let waitingCount = 0;
    let firstTitle = "";
    for (const chat of list) {
      if (chat.busy || chat.waiting) {
        busyCount += 1;
        if (!firstTitle && chat.title.trim()) firstTitle = chat.title.trim();
      }
      if (chat.waiting) waitingCount += 1;
    }
    guard.sync({ busyCount, waitingCount, firstTitle });
  };

  const unsubChats = source.subscribe(sync);
  const unsubLang = language.subscribe(sync);
  const appSub = AppState.addEventListener("change", (next) => {
    if (next === "active") guard.onForeground();
  });
  const unsubExpiring = nativeBackgroundSession.onExpiring(() => {
    guard.onExpiring();
  });

  sync();

  return () => {
    unsubChats();
    unsubLang();
    appSub.remove();
    unsubExpiring();
    guard.dispose();
  };
}
