import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import type {
  DeviceFilesExecutor,
  DeviceFilesStatus,
  DeviceListResult,
  DevicePickFolderResult,
  DeviceReadResult,
  DeviceWriteResult,
} from "./device-files";

export type SaveImageResult = {
  ok: boolean;
  denied?: boolean;
  uri?: string;
  path?: string;
  error?: string;
};

export type PickAttachmentResult = {
  ok: boolean;
  cancelled?: boolean;
  kind?: "image" | "file";
  name?: string;
  mimeType?: string;
  size?: number;
  base64?: string;
  textContent?: string;
  error?: string;
};

type NativeDeviceFiles = {
  getStatus(): Promise<DeviceFilesStatus>;
  requestAllFilesPermission(): Promise<boolean>;
  pickFolder(): Promise<DevicePickFolderResult>;
  removeFolder(id: string): Promise<boolean>;
  listDir(path: string, maxEntries?: number): Promise<DeviceListResult>;
  readFile(path: string, maxBytes?: number): Promise<DeviceReadResult>;
  writeFile(path: string, content: string): Promise<DeviceWriteResult>;
  deleteFile(path: string): Promise<{ ok: boolean; path?: string; error?: string }>;
  mkdir(path: string): Promise<{ ok: boolean; path?: string; error?: string }>;
  saveImageToPhotos?(base64Data: string, mimeType?: string, fileName?: string): Promise<SaveImageResult>;
  pickAttachment?(kind?: "image" | "file"): Promise<PickAttachmentResult>;
};

let cachedNative: NativeDeviceFiles | null | undefined;
function getNative(): NativeDeviceFiles | null {
  if (Platform.OS !== "android" && Platform.OS !== "ios") return null;
  if (cachedNative === undefined) {
    cachedNative = requireOptionalNativeModule<NativeDeviceFiles>("AiuoDeviceFiles");
  }
  return cachedNative;
}

export const nativeDeviceFiles: DeviceFilesExecutor = {
  get supported(): boolean {
    return (Platform.OS === "android" || Platform.OS === "ios") && getNative() !== null;
  },
  async getStatus(): Promise<DeviceFilesStatus> {
    const mod = getNative();
    if (!mod) {
      return { platform: "unsupported", documentsPath: "", externalStoragePath: "", allFilesGranted: false, authorizedFolders: [] };
    }
    return mod.getStatus();
  },
  async requestAllFilesPermission(): Promise<boolean> {
    const mod = getNative();
    return mod ? mod.requestAllFilesPermission() : false;
  },
  async pickFolder(): Promise<DevicePickFolderResult> {
    const mod = getNative();
    return mod ? mod.pickFolder() : { ok: false, error: "Not supported on this platform" };
  },
  async removeFolder(id: string): Promise<boolean> {
    const mod = getNative();
    return mod ? mod.removeFolder(id) : false;
  },
  async listDir(path: string, maxEntries?: number): Promise<DeviceListResult> {
    const mod = getNative();
    if (!mod) return { ok: false, error: "Real device file access is not available", entries: [] };
    return mod.listDir(path, maxEntries);
  },
  async readFile(path: string, maxBytes?: number): Promise<DeviceReadResult> {
    const mod = getNative();
    if (!mod) return { ok: false, error: "Real device file access is not available" };
    return mod.readFile(path, maxBytes);
  },
  async writeFile(path: string, content: string): Promise<DeviceWriteResult> {
    const mod = getNative();
    if (!mod) return { ok: false, error: "Real device file access is not available" };
    return mod.writeFile(path, content);
  },
  async deleteFile(path: string) {
    const mod = getNative();
    if (!mod) return { ok: false, error: "Real device file access is not available" };
    return mod.deleteFile(path);
  },
  async mkdir(path: string) {
    const mod = getNative();
    if (!mod) return { ok: false, error: "Real device file access is not available" };
    return mod.mkdir(path);
  },
};

/** Save base64-encoded image bytes directly to the system Photos / Gallery album. */
export async function saveImageToPhotos(base64Data: string, mimeType?: string, fileName?: string): Promise<SaveImageResult> {
  const mod = getNative();
  if (!mod?.saveImageToPhotos) {
    return { ok: false, error: "unavailable" };
  }
  return mod.saveImageToPhotos(base64Data, mimeType, fileName);
}

/** Pick an image or file attachment from the device using the native OS document/photo picker. */
export async function pickDeviceAttachment(kind: "image" | "file" = "file"): Promise<PickAttachmentResult> {
  const mod = getNative();
  if (!mod?.pickAttachment) {
    return { ok: false, error: "unavailable" };
  }
  return mod.pickAttachment(kind);
}
