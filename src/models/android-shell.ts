import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import type { RootStatus, ShellExecOptions, ShellExecResult, ShellExecutor } from "./shell";

type NativeAndroidShell = {
  checkRoot(): Promise<RootStatus>;
  exec(command: string, options?: ShellExecOptions): Promise<ShellExecResult>;
};

let cachedNative: NativeAndroidShell | null | undefined;
function getNative(): NativeAndroidShell | null {
  if (Platform.OS !== "android") return null;
  if (cachedNative === undefined) {
    cachedNative = requireOptionalNativeModule<NativeAndroidShell>("AiuoAndroidShell");
  }
  return cachedNative;
}

export const androidShell: ShellExecutor = {
  get supported(): boolean {
    return Platform.OS === "android" && getNative() !== null;
  },
  async checkRoot(): Promise<RootStatus> {
    const mod = getNative();
    if (!mod) return { available: false, granted: false, suPath: "", detail: "Not available on this platform" };
    return mod.checkRoot();
  },
  async exec(command: string, options?: ShellExecOptions): Promise<ShellExecResult> {
    const mod = getNative();
    if (!mod) {
      return {
        exitCode: -1,
        stdout: "",
        stderr: "Android shell module is not available on this device.",
        timedOut: false,
        truncated: false,
      };
    }
    return mod.exec(command, options);
  },
};
