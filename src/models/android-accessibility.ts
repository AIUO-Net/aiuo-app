import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import type {
  AccessibilityExecutor,
  AccessibilityStatus,
  InstalledAppInfo,
  ScreenTreeResult,
  ScreenshotResult,
  UiActionRequest,
  UiActionResult,
} from "./accessibility";

type NativeAndroidAccessibility = {
  getStatus(): Promise<AccessibilityStatus>;
  openSettings(): Promise<boolean>;
  listApps(query?: string): Promise<InstalledAppInfo[]>;
  getScreenTree(maxNodes?: number): Promise<ScreenTreeResult>;
  takeScreenshot(maxWidth?: number, quality?: number): Promise<ScreenshotResult>;
  performAction(request: UiActionRequest): Promise<UiActionResult>;
};

let cachedNative: NativeAndroidAccessibility | null | undefined;
function getNative(): NativeAndroidAccessibility | null {
  if (Platform.OS !== "android") return null;
  if (cachedNative === undefined) {
    cachedNative = requireOptionalNativeModule<NativeAndroidAccessibility>("AiuoAndroidAccessibility");
  }
  return cachedNative;
}

export const androidAccessibility: AccessibilityExecutor = {
  get supported(): boolean {
    return Platform.OS === "android" && getNative() !== null;
  },
  async getStatus(): Promise<AccessibilityStatus> {
    const mod = getNative();
    if (!mod) {
      return { connected: false, apiLevel: 0, canTakeScreenshot: false, currentPackage: "", currentActivity: "" };
    }
    return mod.getStatus();
  },
  async openSettings(): Promise<boolean> {
    const mod = getNative();
    return mod ? mod.openSettings() : false;
  },
  async listApps(query?: string): Promise<InstalledAppInfo[]> {
    const mod = getNative();
    return mod ? mod.listApps(query) : [];
  },
  async getScreenTree(maxNodes?: number): Promise<ScreenTreeResult> {
    const mod = getNative();
    if (!mod) return { ok: false, error: "Android accessibility module is not available", nodes: [] };
    return mod.getScreenTree(maxNodes);
  },
  async takeScreenshot(maxWidth?: number, quality?: number): Promise<ScreenshotResult> {
    const mod = getNative();
    if (!mod) return { ok: false, error: "Android accessibility module is not available" };
    return mod.takeScreenshot(maxWidth, quality);
  },
  async performAction(request: UiActionRequest): Promise<UiActionResult> {
    const mod = getNative();
    if (!mod) return { ok: false, error: "Android accessibility module is not available" };
    return mod.performAction(request);
  },
};
