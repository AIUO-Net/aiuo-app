export type AppLifecycleState = "active" | "inactive" | "background";

export type BackgroundLifecycle = {
  /** True while the app is currently in the OS background state. */
  isBackground(): boolean;
  /** Timestamp (ms) of the most recent background state or foreground resume from background, or 0. */
  lastBackgroundAt(): number;
  /** True when the OS warned that the current background execution slice is expiring. */
  isExpiring(): boolean;
  /**
   * Waits until the app is active in the foreground (and ready to resume network calls),
   * or returns `false` immediately if `signal` aborts.
   */
  waitForForeground(signal: AbortSignal): Promise<boolean>;
  /** Subscribe to transitions into background or expiring state. */
  onBackground?(listener: () => void): () => void;
  /** Subscribe to OS background-time expiration warnings. */
  onExpiring?(listener: () => void): () => void;
};

export type BackgroundLifecycleController = BackgroundLifecycle & {
  setAppState(next: AppLifecycleState): void;
  notifyExpiring(): void;
  dispose(): void;
};

export type BackgroundLifecycleOptions = {
  initialState?: AppLifecycleState;
  now?: () => number;
  /** Optional post-foreground hook (e.g., short network settle wait). Resolves `true` if ready, `false` if aborted. */
  afterForeground?: (signal: AbortSignal) => Promise<boolean>;
};

export function createBackgroundLifecycleController(
  options: BackgroundLifecycleOptions = {},
): BackgroundLifecycleController {
  const now = options.now ?? (() => Date.now());
  let state: AppLifecycleState = options.initialState ?? "active";
  let lastBgAt = state === "background" ? now() : 0;
  let expiring = false;

  const bgListeners = new Set<() => void>();
  const expiringListeners = new Set<() => void>();
  const fgWaiters = new Set<() => void>();

  const flushForegroundWaiters = () => {
    const waiters = [...fgWaiters];
    fgWaiters.clear();
    for (const wake of waiters) wake();
  };

  return {
    isBackground() {
      return state === "background";
    },
    lastBackgroundAt() {
      return lastBgAt;
    },
    isExpiring() {
      return expiring;
    },
    setAppState(next) {
      const prev = state;
      state = next;
      if (next === "background") {
        lastBgAt = now();
        for (const fn of [...bgListeners]) fn();
        return;
      }
      if (prev === "background") {
        // Record when the app left background too, so socket errors surfaced right on resume are recognized.
        lastBgAt = now();
      }
      if (next === "active") {
        expiring = false;
        flushForegroundWaiters();
      }
    },
    notifyExpiring() {
      expiring = true;
      lastBgAt = now();
      for (const fn of [...bgListeners]) fn();
      for (const fn of [...expiringListeners]) fn();
    },
    async waitForForeground(signal) {
      if (signal.aborted) return false;
      if (state !== "active") {
        const resumed = await new Promise<boolean>((resolve) => {
          const onWake = () => {
            signal.removeEventListener("abort", onAbort);
            resolve(true);
          };
          const onAbort = () => {
            fgWaiters.delete(onWake);
            resolve(false);
          };
          fgWaiters.add(onWake);
          signal.addEventListener("abort", onAbort, { once: true });
        });
        if (!resumed || signal.aborted) return false;
      }
      if (options.afterForeground) {
        const ready = await options.afterForeground(signal);
        if (!ready || signal.aborted) return false;
      }
      return !signal.aborted;
    },
    onBackground(listener) {
      bgListeners.add(listener);
      return () => {
        bgListeners.delete(listener);
      };
    },
    onExpiring(listener) {
      expiringListeners.add(listener);
      return () => {
        expiringListeners.delete(listener);
      };
    },
    dispose() {
      bgListeners.clear();
      expiringListeners.clear();
      flushForegroundWaiters();
    },
  };
}

export type ActiveLocalSummary = {
  busyCount: number;
  waitingCount: number;
  firstTitle: string;
};

export type NativeBackgroundSessionAdapter = {
  begin(title: string, body: string): Promise<{ ok: boolean }>;
  update(title: string, body: string): Promise<{ ok: boolean }>;
  end(): Promise<{ ok: boolean }>;
};

export type BackgroundGuard = {
  sync(summary: ActiveLocalSummary): void;
  onForeground(): void;
  onExpiring(): void;
  dispose(): void;
};

export function createBackgroundGuard(
  adapter: NativeBackgroundSessionAdapter,
  formatCopy: (summary: ActiveLocalSummary) => { title: string; body: string },
): BackgroundGuard {
  let active = false;
  let lastSummary: ActiveLocalSummary = { busyCount: 0, waitingCount: 0, firstTitle: "" };
  let lastTitle = "";
  let lastBody = "";
  let needsRearmOnForeground = false;
  let disposed = false;

  const startSession = (title: string, body: string) => {
    active = true;
    lastTitle = title;
    lastBody = body;
    void adapter.begin(title, body).then(
      (res) => {
        if (!res?.ok && active && !disposed) {
          needsRearmOnForeground = true;
        } else {
          needsRearmOnForeground = false;
        }
      },
      () => {
        if (active && !disposed) needsRearmOnForeground = true;
      },
    );
  };

  return {
    sync(summary) {
      if (disposed) return;
      lastSummary = summary;
      if (summary.busyCount <= 0) {
        needsRearmOnForeground = false;
        if (active) {
          active = false;
          lastTitle = "";
          lastBody = "";
          void adapter.end().catch(() => undefined);
        }
        return;
      }
      const { title, body } = formatCopy(summary);
      if (!active) {
        startSession(title, body);
        return;
      }
      if (title !== lastTitle || body !== lastBody) {
        lastTitle = title;
        lastBody = body;
        void adapter.update(title, body).then(
          (res) => {
            if (!res?.ok && active && !disposed) needsRearmOnForeground = true;
          },
          () => {
            if (active && !disposed) needsRearmOnForeground = true;
          },
        );
      }
    },
    onForeground() {
      if (disposed || lastSummary.busyCount <= 0) return;
      if (needsRearmOnForeground || !active) {
        const { title, body } = formatCopy(lastSummary);
        startSession(title, body);
      }
    },
    onExpiring() {
      if (disposed || lastSummary.busyCount <= 0) return;
      needsRearmOnForeground = true;
    },
    dispose() {
      disposed = true;
      needsRearmOnForeground = false;
      if (active) {
        active = false;
        void adapter.end().catch(() => undefined);
      }
    },
  };
}
